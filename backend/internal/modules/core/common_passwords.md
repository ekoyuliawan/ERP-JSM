# common_passwords.txt

Passwords the policy refuses as too common (`password.go`, spec #390): no server outside the Instance is asked.

- **Source**: `source_data/10_million_password_list_top_1M.txt` in the npm package `fxa-common-password-list@0.0.4` (Mozilla), a copy of the list of that name in OWASP SecLists (Daniel Miessler, Jason Haddix): <https://github.com/danielmiessler/SecLists>.
- **Licence**: the copy states Creative Commons Attribution-ShareAlike 3.0 (<https://creativecommons.org/licenses/by-sa/3.0/>). That licence covers this list, not the code around it.
- **Changes from the source**: only the entries of 12 to 128 characters, lower-cased, without repeats, sorted.

Regenerate from the unpacked package:

```sh
python3 -c 'import sys
kept = set()
for line in open(sys.argv[1], "rb"):
    try:
        password = line.rstrip(b"\r\n").decode()
    except UnicodeDecodeError:
        continue
    if 12 <= len(password) <= 128:
        kept.add(password.lower())
sys.stdout.buffer.write("".join(p + "\n" for p in sorted(kept)).encode())
' 10_million_password_list_top_1M.txt > common_passwords.txt
```
