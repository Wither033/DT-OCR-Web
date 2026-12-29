"""Build a two-page, raster-only sample without OCR, text or answer layers."""
from pathlib import Path
from reportlab.pdfgen import canvas
from pypdf import PdfReader
folder=Path('web/samples')
pdf=folder/'field-notes.pdf'
doc=canvas.Canvas(str(pdf),pagesize=(570,730),invariant=1,pageCompression=1)
doc.setTitle('Field Notes | DT-OCR Web | Synthetic test document')
doc.setAuthor('DT-OCR Web')
for i in (1,2):
    doc.drawImage(str(folder/f'page-{i}.png'),0,0,width=570,height=730)
    doc.showPage()
doc.save()
pages=PdfReader(str(pdf)).pages
assert len(pages)==2 and all(not p.extract_text().strip() and len(p.images)==1 for p in pages)
print('2 image-only pages, no extractable text')
