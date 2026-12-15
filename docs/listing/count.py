import re, sys
t = open(__file__.replace("count.py", "listing.md")).read()
def sect(name):
    m = re.search(r"## " + re.escape(name) + r".*?\n(.*?)\n\n", t, re.S)
    return m.group(1) if m else ""
intro = re.search(r"## App introduction.*?\n\*\*(.+?)\*\*", t, re.S).group(1)
details = re.search(r"## App details.*?\n(.+?)\n", t, re.S).group(1)
print("intro", len(intro))
print("details", len(details))
for line in sect("Feature list").splitlines():
    s = re.sub(r"^\d+\. ", "", line)
    print("feature", len(s), s)
for line in sect("App card subtitle").splitlines():
    for b in re.findall(r"\*\*(.+?)\*\*", line):
        print("subtitle", len(b), b)
