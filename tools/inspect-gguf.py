"""Developer-only tensor audit for the pinned converter and independent GGUF.
Run from the project root with the conversion environment and --compare DIR
to additionally compare with the public files listed in public-models.json.
"""
from pathlib import Path
import argparse
import hashlib
import json
import struct
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / ".work/converter/gguf-py"))
import gguf


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read_model(folder, spec):
    path = folder / spec["file"]
    if path.stat().st_size != spec["bytes"] or digest(path) != spec["sha256"]:
        raise ValueError(f"Unexpected model file {path.name}")
    return gguf.GGUFReader(str(path))


def analyze(model, other=None):
    peer = {t.name: t for t in other.tensors} if other else {}
    if peer and set(peer) != {t.name for t in model.tensors}:
        raise ValueError("Tensor names differ")
    counts = {}
    same = {}
    changes = []
    stats = {"nonfinite_scalars_or_scales": 0, "q8_blocks": 0, "zero_q8_scales": 0}
    for t in model.tensors:
        kind = t.tensor_type.name
        counts[kind] = counts.get(kind, 0) + 1
        flat = t.data.reshape(-1)
        if kind == "Q8_0":
            # A block stores a binary16 scale followed by 32 signed bytes.
            scales = flat.view(np.uint8).reshape(-1, 34)[:, :2].view("<f2").reshape(-1)
            stats["q8_blocks"] += scales.size
            stats["zero_q8_scales"] += int(np.count_nonzero(scales == 0))
            checked = scales
        elif kind in ("F16", "F32"):
            checked = flat
        else:
            raise ValueError(f"Unexpected type {kind}")
        for start in range(0, checked.size, 1048576):
            part = checked[start:start + 1048576]
            stats["nonfinite_scalars_or_scales"] += part.size - int(np.isfinite(part).sum())
        if peer:
            u = peer[t.name]
            if u.tensor_type != t.tensor_type or u.data.size != t.data.size:
                raise ValueError(f"Incompatible tensor {t.name}")
            b = u.data.reshape(-1)
            different = 0
            max_delta = 0.
            for start in range(0, flat.size, 1048576):
                a_piece = flat[start:start + 1048576]
                b_piece = b[start:start + 1048576]
                if np.array_equal(a_piece.view(np.uint8), b_piece.view(np.uint8)):
                    continue
                different += int(np.count_nonzero(a_piece != b_piece))
                max_delta = max(max_delta, float(np.max(np.abs(
                    a_piece.astype(np.float64) - b_piece.astype(np.float64)))))
            if different:
                changes.append({"tensor": t.name, "type": kind, "different_values": different,
                                "max_abs_delta": max_delta, "values": flat.size})
            else:
                same[kind] = same.get(kind, 0) + 1
    data = {"tensors": counts, **stats}
    if peer:
        data.update({"equal_tensors": same, "changes": changes,
                     "other_metadata_keys": sorted(set(other.fields) - set(model.fields))})
    return data


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--compare", type=Path, help="folder containing both pinned public GGUF files")
    p.add_argument("--out", type=Path, default=ROOT / ".work/model-audit.json")
    args = p.parse_args()
    specs = json.loads((ROOT / "tools/official-models.json").read_text("utf-8"))[:2]
    other = json.loads((ROOT / "tools/public-models.json").read_text("utf-8"))[:2]
    report = {"installed": specs}
    if args.compare:
        report["comparison"] = other
    source = ROOT / ".work/source/DT-OCR-1.0/model.safetensors"
    if source.exists():
        with source.open("rb") as stream:
            length, = struct.unpack("<Q", stream.read(8))
            header = json.loads(stream.read(length))
            header.pop("__metadata__", None)
        report["checkpoint"] = {"sha256": digest(source), "tensor_count": len(header),
                                "mtp_keys": [k for k in header if "mtp" in k.lower()]}
    for spec, ref in zip(specs, other):
        local = read_model(ROOT / "web/models", spec)
        public = read_model(args.compare, ref) if args.compare else None
        audit = analyze(local, public)
        report[spec["key"]] = audit
        print(spec["key"], audit["tensors"], audit.get("equal_tensors"), flush=True)
        if audit["nonfinite_scalars_or_scales"]:
            raise ValueError("Found non-finite values")
    args.out.parent.mkdir(exist_ok=True, parents=True)
    args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
