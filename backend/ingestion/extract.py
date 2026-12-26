"""Extract one PDF page locally. Release MuPDF before running the OCR subprocess."""
import csv
import io
import math
import os
import subprocess
from pathlib import Path

import pymupdf
from PIL import Image, ImageFilter, ImageOps

from backend.ingestion.pdf import reader_lock


def recognize(image):
    executable = os.getenv("MEDSHELF_TESSERACT", r"C:\Program Files\Tesseract-OCR\tesseract.exe")
    image = ImageOps.autocontrast(image).filter(ImageFilter.SHARPEN)
    best_text, best_score = "", 0
    for angle in (0, 90, 270, 180):
        buffer = io.BytesIO()
        image.rotate(angle, expand=True).save(buffer, format="PNG")
        result = subprocess.run(
            [executable, "stdin", "stdout", "-l", "eng", "--psm", "6", "tsv"],
            input=buffer.getvalue(), capture_output=True, timeout=40, check=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        words, weights = [], []
        for row in csv.DictReader(io.StringIO(result.stdout.decode("utf-8")), delimiter="\t", quoting=csv.QUOTE_NONE):
            word = (row.get("text") or "").strip()
            if word and row["level"] == "5":
                words.append(word)
                weights.append(max(0, float(row["conf"])) * len(word))
        score = sum(weights)
        if score > best_score:
            best_score, best_text = score, " ".join(words)
        if words and score / sum(map(len, words)) >= 88:
            break
    if not best_text:
        raise ValueError("OCR found no readable text")
    return best_text


def extract_page(path: Path, number: int):
    with reader_lock, pymupdf.open(path) as doc:
        page = doc[number - 1]
        native = page.get_text(sort=True).strip()
        # A native header can coexist with a scanned body.
        images = page.get_image_info()
        if native and not images:
            return native, "text"
        if not images and not native and not page.get_drawings():
            return "", "blank"
        rect = page.rect
        zoom = min(300 / 72, 4096 / max(rect.width, rect.height),
                   math.sqrt(10000000 / max(1, rect.width * rect.height)))
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csGRAY, alpha=False)
        image = Image.frombytes("L", (pix.width, pix.height), pix.samples)
    if image.getextrema()[0] == image.getextrema()[1]:
        return native, "text" if native else "blank"
    scanned = recognize(image)
    if native:
        return native + ("\n" + scanned if scanned.casefold() not in native.casefold() else ""), "mixed"
    return scanned, "ocr"
