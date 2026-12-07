"""解包 Termux .deb（ar + data.tar.xz）到 release/node-runtime。"""
import lzma
import os
import shutil
import sys
import tarfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RELEASE = os.path.join(ROOT, "release")
OUT = os.environ.get("N0TS_NODE_RUNTIME") or os.path.join(RELEASE, "node-runtime")
DEBS = os.environ.get("N0TS_DEB_DIR") or os.path.join(RELEASE, "debs")


def read_ar(path):
    """返回 (name, bytes) 列表。"""
    entries = []
    with open(path, "rb") as f:
        assert f.read(8) == b"!<arch>\n"
        while True:
            header = f.read(60)
            if len(header) < 60:
                break
            name = header[:16].decode("utf-8", "ignore").strip().rstrip("/")
            size = int(header[48:58].decode().strip())
            data = f.read(size)
            if size % 2:
                f.read(1)
            entries.append((name, data))
    return entries


def extract(deb_path):
    name = os.path.basename(deb_path).replace(".deb", "")
    for entry, data in read_ar(deb_path):
        if not entry.startswith("data.tar"):
            continue
        raw = lzma.decompress(data) if entry.endswith(".xz") else data
        tmp = os.path.join(RELEASE, f"_{name}.tar")
        with open(tmp, "wb") as f:
            f.write(raw)
        with tarfile.open(tmp) as tar:
            for member in tar.getmembers():
                if member.issym():
                    continue
                member.name = member.name.lstrip("./")
                if not member.name:
                    continue
                target = os.path.join(OUT, member.name)
                if member.isdir():
                    os.makedirs(target, exist_ok=True)
                    continue
                os.makedirs(os.path.dirname(target), exist_ok=True)
                src = tar.extractfile(member)
                if src is None:
                    continue
                with open(target, "wb") as f:
                    shutil.copyfileobj(src, f)
                os.chmod(target, 0o755)
        os.remove(tmp)
        print(f"{name}: extracted {entry}")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for item in sorted(os.listdir(DEBS)):
        if item.endswith(".deb"):
            extract(os.path.join(DEBS, item))
    print("done ->", OUT)
