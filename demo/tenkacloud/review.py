"""ProofDesk's independent verifier for a declarative TenkaCloud exercise.

Launches only an operator-chosen simulator with an operator-supplied digest.
The delivery is JSON data, not code. No cloud credentials or real cloud calls.
"""

import argparse
import contextlib
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request


def bounded_text(value, maximum):
    return isinstance(value, str) and 0 < len(value.strip()) <= maximum


def validated(data, work_order=False):
    required = {"id", "vpcCidr", "managementCidr", "solutionCidr"}
    required |= {"quote"} if work_order else {"title", "brief"}
    if not isinstance(data, dict) or set(data) != required:
        raise ValueError("Unknown or missing fields in exercise delivery")
    if not isinstance(data["id"], str) or not re.fullmatch(r"[a-z][a-z0-9-]{4,40}", data["id"]):
        raise ValueError("Invalid exercise identifier")
    if work_order:
        if type(data["quote"]) is not int or data["quote"] != 125:
            raise ValueError("The negotiated quote is 125 test credits")
    elif not bounded_text(data["title"], 90) or not bounded_text(data["brief"], 350):
        raise ValueError("Title or brief exceeds the configured bound")
    vpc, management, solution = (
        ipaddress.IPv4Network(data[name])
        for name in ("vpcCidr", "managementCidr", "solutionCidr")
    )
    if not vpc.subnet_of(ipaddress.IPv4Network("10.0.0.0/8")) or vpc.prefixlen != 16:
        raise ValueError("Use a dedicated private /16 practice network")
    if not all(n.subnet_of(vpc) and n.prefixlen == 24 for n in (management, solution)):
        raise ValueError("Both /24 subnets must belong to the practice VPC")
    if solution.overlaps(management):
        raise ValueError("The solution overlaps the management subnet")
    return data


def digest_file(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


@contextlib.contextmanager
def runtime(binary):
    with tempfile.TemporaryDirectory(prefix="proofdesk-tenka-") as directory:
        root = Path(directory)
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0))
            port = reserved.getsockname()[1]
        token_file = root / "operator-token"
        endpoint = f"http://127.0.0.1:{port}"
        env = {"PATH": "/nonexistent", "HOME": str(root)}
        with subprocess.Popen(
            [str(binary), "--listen", f"127.0.0.1:{port}", "--state",
             str(root / "state.sqlite"), "--token-file", str(token_file)],
            cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ) as process:
            try:
                opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                deadline = time.monotonic() + 20
                token = ""
                while time.monotonic() < deadline and process.poll() is None:
                    if token_file.is_file():
                        token = token_file.read_text().strip()
                        req = urllib.request.Request(
                            endpoint + "/_simulator/health",
                            headers={"X-Simulator-Token": token},
                        )
                        try:
                            with opener.open(req, timeout=1) as res:
                                if res.status == 200:
                                    break
                        except OSError:
                            pass
                    time.sleep(0.1)
                else:
                    raise RuntimeError("Owned local simulator failed readiness")
                yield endpoint, token
            finally:
                if process.poll() is None:
                    process.terminate()
                    try:
                        if process.wait(timeout=10) != 0:
                            raise RuntimeError("Simulator shutdown failed")
                    except subprocess.TimeoutExpired as exc:
                        process.kill()
                        process.wait(timeout=3)
                        raise RuntimeError("Simulator did not shut down cleanly") from exc


def ec2_client(endpoint, token):
    import boto3
    from botocore.config import Config
    from botocore.session import Session

    wire = Session()
    for key in ("profile", "config_file", "credentials_file"):
        wire.set_config_variable(key, None if key == "profile" else os.devnull)
    ec2 = boto3.Session(botocore_session=wire).client(
        "ec2", endpoint_url=endpoint, region_name="us-east-1",
        aws_access_key_id="TCSIMPROOFDESK", aws_secret_access_key="not-a-real-credential",
        config=Config(proxies={}, retries={"max_attempts": 0}, connect_timeout=2, read_timeout=8),
    )
    ec2.meta.events.register(
        "before-sign.ec2", lambda request, **_: request.headers.add_header("X-Simulator-Token", token)
    )

    def local_only(request, **_):
        if not (request.url == endpoint or request.url.startswith(endpoint + "/")):
            raise RuntimeError("Attempted to leave the isolated simulator")

    ec2.meta.events.register("before-send.ec2", local_only)
    return ec2


def score(observed_subnets, vpc_id, required_cidr):
    return 100 if any(
        row.get("VpcId") == vpc_id and row.get("CidrBlock") == required_cidr
        for row in observed_subnets
    ) else 0


def inspect(ec2, order, delivery, exercise_wrong_first=False):
    vpc_id = ec2.create_vpc(CidrBlock=delivery["vpcCidr"])["Vpc"]["VpcId"]
    subnet_ids = []
    try:
        subnet_ids.append(ec2.create_subnet(
            VpcId=vpc_id, CidrBlock=order["managementCidr"]
        )["Subnet"]["SubnetId"])

        def grade():
            # This simulator revision exposes a bounded unfiltered list.
            # Each review owns a fresh database; scope the score by VPC ID.
            subnets = ec2.describe_subnets()["Subnets"]
            if score(subnets, vpc_id, order["managementCidr"]) != 100:
                raise RuntimeError("The management subnet was not preserved")
            return score(subnets, vpc_id, order["solutionCidr"])

        before = grade()
        after_wrong = None
        if exercise_wrong_first:
            wrong = next(
                str(block) for block in ipaddress.IPv4Network(order["vpcCidr"]).subnets(new_prefix=24)
                if str(block) not in {order["managementCidr"], order["solutionCidr"], delivery["solutionCidr"]}
            )
            subnet_ids.append(ec2.create_subnet(VpcId=vpc_id, CidrBlock=wrong)["Subnet"]["SubnetId"])
            after_wrong = grade()
        subnet_ids.append(ec2.create_subnet(
            VpcId=vpc_id, CidrBlock=delivery["solutionCidr"]
        )["Subnet"]["SubnetId"])
        after = grade()
    finally:
        for subnet_id in reversed(subnet_ids):
            ec2.delete_subnet(SubnetId=subnet_id)
        ec2.delete_vpc(VpcId=vpc_id)
    cleared = not ec2.describe_subnets()["Subnets"] and not ec2.describe_vpcs()["Vpcs"]
    return {
        "before": before, "afterWrongSubnet": after_wrong, "afterSolution": after,
        "cleanupVerified": cleared,
        "accepted": before == 0 and (after_wrong in (None, 0)) and after == 100 and cleared,
    }


def read_bounded(path):
    with path.open("rb") as handle:
        raw = handle.read(4097)
    if len(raw) > 4096:
        raise ValueError("Exercise JSON exceeds 4 KiB")
    return raw, json.loads(raw)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--simulator", type=Path, required=True)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--order", type=Path, required=True)
    parser.add_argument("--delivery", type=Path, required=True)
    parser.add_argument("--wrong-first", action="store_true")
    args = parser.parse_args()
    binary = args.simulator.resolve(strict=True)
    if not re.fullmatch(r"[a-f0-9]{64}", args.sha256) or digest_file(binary) != args.sha256:
        raise SystemExit("Simulator SHA-256 mismatch")
    order_raw, order = read_bounded(args.order)
    order = validated(order, work_order=True)
    raw, delivery = read_bounded(args.delivery)
    delivery = validated(delivery)
    if any(order[name] != delivery[name] for name in ("id", "vpcCidr", "managementCidr")):
        raise SystemExit("Delivery does not match the buyer's exercise or baseline network")
    with runtime(binary) as (endpoint, token):
        proof = inspect(ec2_client(endpoint, token), order, delivery, args.wrong_first)
    print(json.dumps({
        "orderSha256": hashlib.sha256(order_raw).hexdigest(),
        "artifactSha256": hashlib.sha256(raw).hexdigest(),
        "simulatorSha256": args.sha256,
        "verdict": proof,
    }, indent=2))
    return 0 if proof["accepted"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
