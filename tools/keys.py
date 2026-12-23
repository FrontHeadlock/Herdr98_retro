"""The layout's section of Herdr's keys.json, for tools/install.sh and tools/uninstall.sh.

  python3 -I tools/keys.py add    <person's keys.json> <this repository's keys.json> [--write]
  python3 -I tools/keys.py remove <person's keys.json> <this repository's keys.json> [--write]

Only the section "layout:Herdr98_retro" is ever touched. add puts it in, or adds the keys an older one lacks; a key
the person gave another action stays theirs. remove takes the section out when it holds nothing but this
repository's keys. A section that is put in or taken out whole leaves the rest of the file as it was typed.
Prints one line that says what changes (nothing without --write). Exit 0: done or nothing to do, 1: cannot.
"""
import json, os, sys, tempfile

SECTION = "layout:Herdr98_retro"


def dump(data):
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def put_in(text, keys):
    """The file's text with the section before its last brace; None when that does not read back as meant."""
    body = text.rstrip()[:-1].rstrip()
    section = json.dumps({SECTION: keys}, indent=2, ensure_ascii=False)[2:-2]
    out = f"{body}{'' if body.endswith('{') else ','}\n{section}\n}}\n"
    want = json.loads(text)
    want[SECTION] = keys
    return out if json.loads(out) == want else None


def take_out(text):
    """The file's text without the section; None when it is not plain where that begins or ends."""
    name = json.dumps(SECTION)
    at = text.find(name)
    if at < 0 or text.find(name, at + 1) >= 0:
        return None
    try:
        start = text.index("{", at + len(name))
        _value, end = json.JSONDecoder().raw_decode(text, start)
        before, after = text[:at].rstrip(), text[end:]
        if before.endswith(","):
            before = before[:-1]
        elif after.lstrip().startswith(","):
            after = after.lstrip()[1:]
        out = before + (after if after[:1] in ("\r", "\n") else "\n" + after.lstrip())
        want = json.loads(text)
        del want[SECTION]
        return out if json.loads(out) == want else None
    except ValueError:
        return None


def write(path, text):
    # Through a link to the file it points to, whole or not at all.
    path = os.path.realpath(path)
    fd, temp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".keys-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.chmod(temp, os.stat(path).st_mode & 0o777)
        os.replace(temp, path)
    except BaseException:
        os.unlink(temp)
        raise


def main(argv):
    action, path, ours_path = argv[0], argv[1], argv[2]
    with open(ours_path, encoding="utf-8") as f:
        ours = json.load(f)[SECTION]
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        data = json.loads(text)
        if not isinstance(data, dict) or not isinstance(data.get(SECTION, {}), dict):
            raise ValueError("not an object of sections")
    except (OSError, ValueError) as e:
        print(f"keys.json could not be read ({e}): left as it is")
        return 1
    theirs, out = data.get(SECTION), None
    if action == "add" and theirs is None:
        said, out = f"keys.json: add the section {SECTION} ({len(ours)} keys)", put_in(text, ours) or dump({**data, SECTION: ours})
    elif action == "add":
        new = {k: v for k, v in ours.items() if k not in theirs}
        kept = [f"{k} = {theirs[k]}" for k, v in ours.items() if k in theirs and theirs[k] != v]
        said = f"keys.json: add {', '.join(new)}" if new else "keys.json: nothing to add"
        if kept:
            said += f" (yours stay: {', '.join(kept)})"
        if new:
            said += "; the file is laid out anew"
            out = dump({**data, SECTION: {**theirs, **new}})
    elif theirs is None:
        said = "keys.json: the section is not there"
    elif any(ours.get(k) != v for k, v in theirs.items()):
        said = f"keys.json: the section {SECTION} has keys of yours in it: left as it is"
    else:
        said = f"keys.json: take out the section {SECTION}"
        out = take_out(text) or dump({k: v for k, v in data.items() if k != SECTION})
    if out is not None and "--write" in argv:
        try:
            write(path, out)
        except (OSError, ValueError) as e:  # ValueError: half a character ("\ud83d") is JSON, but no text to write
            print(f"keys.json could not be written ({e}): left as it is")
            return 1
    print(said)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
