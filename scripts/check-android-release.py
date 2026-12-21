"""Check signed Blossom APKs before publishing. Requires Android SDK Build Tools on PATH."""
import argparse
import hashlib
from pathlib import Path
import re
import shutil
import subprocess

APP_ID = "io.github.agammann.blossom"
LAST_DEBUG_APK = "6c6fc909b060885eb567b0c98f7ef6499903ac18c2c43389f0a1e46676ea993e"


def signing_certificate(signature, path):
    lines = signature.splitlines()
    counts = [line for line in lines if re.match(r"\s*Number of signers\b", line, re.I)]
    # Count even unknown or malformed records before accepting either Build Tools format.
    certs = [line for line in lines if re.search(r"\bcertificate\s+SHA-?256\b", line, re.I)]
    if counts != ["Number of signers: 1"] or len(certs) != 1:
        raise ValueError(f"{path}: expected exactly one signing certificate")
    match = re.fullmatch(r"(Signer #1|V3\.0 Signer:) certificate SHA-256 digest: ([0-9a-fA-F]{64})",
                         certs[0])
    signer_lines = [line for line in lines if re.search(r"\bSigner\b", line)]
    if not match or any(not line.startswith(match[1] + " ") for line in signer_lines):
        raise ValueError(f"{path}: expected exactly one signing certificate")
    if any(re.fullmatch(r"[0-9a-fA-F]+", line.strip()) for line in lines):
        raise ValueError(f"{path}: unexpected digest continuation")
    return match[2].lower()


def inspect_apk(path):
    def run(tool, *args):
        return subprocess.check_output([shutil.which(tool) or tool, *args, str(path.resolve())],
                                       text=True, encoding="utf-8")

    signature = run("apksigner", "verify", "--verbose", "--print-certs")
    cert = signing_certificate(signature, path)
    badging = run("aapt", "dump", "badging")
    package = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']*)'", badging, re.M)
    if not package or package[1] != APP_ID:
        raise ValueError(f"{path}: expected package {APP_ID}")
    debug = "application-debuggable" in badging.splitlines() or "CN=Android Debug" in signature
    return int(package[2]), package[3], cert, debug


def check(previous, candidate, first_release_cert=None):
    old_code, _, old_cert, _ = inspect_apk(previous)
    code, name, cert, debug = inspect_apk(candidate)
    if code <= old_code:
        raise ValueError(f"versionCode must increase ({old_code} -> {code})")
    if first_release_cert is not None:
        if (code, name) != (5, "1.0.4") or hashlib.sha256(previous.read_bytes()).hexdigest() != LAST_DEBUG_APK:
            raise ValueError("First signing key is only for the published 1.0.3 to 1.0.4 transition")
        if cert == old_cert or cert != first_release_cert.replace(":", "").lower():
            raise ValueError("Expected the new release certificate from the backed-up keystore")
    elif cert != old_cert:
        raise ValueError(f"Signing certificate changed ({old_cert} -> {cert})")
    if debug:
        raise ValueError("Refusing a debuggable APK or Android debug signer")
    print(f"{APP_ID} {name} ({old_code} -> {code}), certificate SHA-256 {cert}")
    print("New signing history: reinstall required" if first_release_cert else "Signing certificate matches")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--first-release-cert", help="1.0.4 only: SHA-256 from the new release keystore")
    args = parser.parse_args()
    try:
        check(args.previous, args.candidate, args.first_release_cert)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Release check failed: {error}\n")
