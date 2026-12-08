#!/usr/bin/env python3
"""Verify matching extension versions and shared draft translation files."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

FULL = Path(__file__).resolve().parents[1]
MANIFEST = "extension/manifest.json"
COMPOSER_FILES = (
    "suite/composer-translation.js",
    "suite/composer-translation-content.js",
    "suite/composer-translation.css",
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def inspect_source(root):
    manifest = json.loads((root / MANIFEST).read_bytes())
    extension = root / "extension"
    model_files = sorted(path.relative_to(extension).as_posix()
                         for path in (extension / "translation").rglob("*")
                         if path.is_file())
    if not model_files:
        raise ValueError(f"Translation directory is empty: {root}")
    shared = {name: digest((extension / name).read_bytes())
              for name in (*COMPOSER_FILES, *model_files)}
    return manifest, shared


def inspect_zip(path, manifest, shared):
    with ZipFile(path) as bundle:
        names = bundle.namelist()
        manifests = [name for name in names if name == MANIFEST or name.endswith("/" + MANIFEST)]
        if len(manifests) != 1:
            raise ValueError(f"Expected one extension manifest in {path}")
        if json.loads(bundle.read(manifests[0])) != manifest:
            raise ValueError(f"Manifest differs from source: {path}")
        prefix = manifests[0].removesuffix("manifest.json")
        composer = {prefix + key for key in COMPOSER_FILES}
        paths = [name.removeprefix(prefix) for name in names
                 if name in composer
                 or (name.startswith(prefix + "translation/") and not name.endswith("/"))]
        if len(paths) != len(shared) or set(paths) != set(shared):
            raise ValueError(f"Shared file list differs from source: {path}")
        for name in paths:
            if digest(bundle.read(prefix + name)) != shared[name]:
                raise ValueError(f"Shared file differs from source: {path}: {name}")
        corrupt = bundle.testzip()
        if corrupt:
            raise ValueError(f"Corrupt archive entry: {path}: {corrupt}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("lite", type=Path, help="Lite checkout root")
    parser.add_argument("--version", help="Expected extension version or v-prefixed Git tag")
    parser.add_argument("--full-zip", type=Path)
    parser.add_argument("--lite-zip", type=Path)
    args = parser.parse_args()

    full_manifest, full_shared = inspect_source(FULL)
    lite_manifest, lite_shared = inspect_source(args.lite)
    version = full_manifest["version"]
    if lite_manifest["version"] != version:
        raise ValueError(f"Full version {version} differs from Lite version {lite_manifest['version']}")
    if args.version and args.version.removeprefix("v") != version:
        raise ValueError(f"Expected {args.version}, found {version}")
    differences = sorted(name for name in full_shared.keys() | lite_shared.keys()
                         if full_shared.get(name) != lite_shared.get(name))
    if differences:
        raise ValueError("Different shared translation files:\n" + "\n".join(differences))
    for bundle, manifest, shared in ((args.full_zip, full_manifest, full_shared),
                                     (args.lite_zip, lite_manifest, lite_shared)):
        if bundle:
            inspect_zip(bundle, manifest, shared)
    print(f"v{version}: {len(full_shared)} shared translation files match")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError) as error:
        raise SystemExit(str(error)) from error
