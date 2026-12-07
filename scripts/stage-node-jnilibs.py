"""把 Termux 的 node 与依赖库改名成 Android jniLibs 能提取的 lib*.so，
并原地替换 DT_NEEDED 里的 soname（同长度或更短，NUL 填充）。"""
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.environ.get("N0TS_NODE_RUNTIME") or os.path.join(ROOT, "release", "node-runtime")
SRC = os.path.join(SRC, "data", "data", "com.termux", "files", "usr")
ABI = os.environ.get("N0TS_ANDROID_ABI") or "arm64-v8a"
DST = os.path.join(ROOT, "android", "app", "src", "main", "jniLibs", ABI)

RENAMES = {
    "libz.so.1": "libz.so",
    "libcrypto.so.3": "libcrypto.so",
    "libssl.so.3": "libssl.so",
    "libicudata.so.79": "libicudata.so",
    "libicui18n.so.79": "libicui18n.so",
    "libicuuc.so.79": "libicuuc.so",
    "libsqlite3.so.3.54.1": "libsqlite3.so",
}

# 原始文件名 -> 目标文件名
FILES = {
    "libc++_shared.so": "libc++_shared.so",
    "libcares.so": "libcares.so",
    "libffi.so": "libffi.so",
    "libz.so.1.4": "libz.so",
    "libcrypto.so.3": "libcrypto.so",
    "libssl.so.3": "libssl.so",
    "libicudata.so.79.1": "libicudata.so",
    "libicui18n.so.79.1": "libicui18n.so",
    "libicuuc.so.79.1": "libicuuc.so",
    "libsqlite3.so.3.54.1": "libsqlite3.so",
}


def patch_needed(data: bytearray) -> bytearray:
    for old, new in RENAMES.items():
        needle = old.encode() + b"\x00"
        replacement = new.encode() + b"\x00" * (len(needle) - len(new.encode()))
        data = data.replace(needle, replacement)
    return data


def main():
    os.makedirs(DST, exist_ok=True)
    # node 本体
    with open(os.path.join(SRC, "bin", "node"), "rb") as f:
        node = bytearray(f.read())
    node = patch_needed(node)
    with open(os.path.join(DST, "libnode.so"), "wb") as f:
        f.write(node)

    for name, target in FILES.items():
        with open(os.path.join(SRC, "lib", name), "rb") as f:
            data = bytearray(f.read())
        data = patch_needed(data)
        with open(os.path.join(DST, target), "wb") as f:
            f.write(data)
    print("staged ->", DST, len(os.listdir(DST)), "files")


if __name__ == "__main__":
    main()
