#!/usr/bin/env python3
"""Post-process the report docx:
1. Patch footer PAGE fields with \\* arabic (toc.md rule).
2. Remove empty <w:pgNumType/> elements.
3. Remove the duplicate first TOC entry: docx-js 9.15.3's TableOfContents
   pre-bakes a hyperlink entry inside the field's separate paragraph, and
   add_toc_placeholders.py injects the full entry list after it - the first
   heading would render twice.
"""
import re
import shutil
import sys
import zipfile
from io import BytesIO

path = sys.argv[1]
tmp = path + ".tmp"

with zipfile.ZipFile(path, "r") as zin:
    items = zin.infolist()
    data = {i.filename: zin.read(i.filename) for i in items}

changed = []
for name in list(data.keys()):
    if re.match(r"word/footer\d*\.xml$", name):
        xml = data[name].decode("utf-8")
        new = re.sub(
            r"(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)",
            r"\1 PAGE \\* arabic \\* MERGEFORMAT \2",
            xml,
        )
        if new != xml:
            data[name] = new.encode("utf-8")
            changed.append(name + " (PAGE -> arabic)")

doc = data["word/document.xml"].decode("utf-8")
n_before = doc.count("<w:pgNumType/>")
doc = doc.replace("<w:pgNumType/>", "")
if n_before:
    changed.append(f"document.xml (removed {n_before} empty pgNumType)")

# ── de-duplicate the first TOC entry ──
# The TOC field paragraph looks like: <w:p> ... <w:instrText>TOC \h ...</w:instrText>
# ... <w:fldChar separate/> ... <w:hyperlink ...>...</w:hyperlink> </w:p>
# Strip that embedded hyperlink (it has no cached page number and duplicates
# the first placeholder entry injected after the paragraph).
from lxml import etree
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
root = etree.fromstring(doc.encode("utf-8"))
removed = 0
for para in root.iter(f"{{{W}}}p"):
    instrs = [it.text or "" for it in para.iter(f"{{{W}}}instrText")]
    if not any(t.strip().startswith("TOC") for t in instrs):
        continue
    for hl in list(para.findall(f"{{{W}}}hyperlink")):
        para.remove(hl)
        removed += 1
doc = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True).decode("utf-8")
if removed:
    changed.append(f"document.xml (removed {removed} duplicate TOC hyperlink entr{'y' if removed == 1 else 'ies'})")

data["word/document.xml"] = doc.encode("utf-8")

with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
    for i in items:
        zout.writestr(i, data[i.filename])
shutil.move(tmp, path)
print("patched:", changed if changed else "nothing to change")
