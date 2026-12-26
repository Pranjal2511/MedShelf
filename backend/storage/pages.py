"""Persistent page queue. A pending row stays pending until its result commits."""
from contextlib import closing

SCHEMA = """CREATE TABLE IF NOT EXISTS pages (
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    number INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    text TEXT NOT NULL DEFAULT '', method TEXT, error TEXT,
    PRIMARY KEY (book_id, number))"""


def enqueue(db, book_id, count):
    db.executemany("INSERT OR IGNORE INTO pages(book_id,number) VALUES (?,?)",
                   ((book_id, n) for n in range(1, count + 1)))


class PageStore:
    def __init__(self, books):
        self.books = books
        self.active_book = None

    def next_page(self):
        with closing(self.books._connect()) as db:
            return db.execute("SELECT book_id,number FROM pages WHERE status='pending' ORDER BY rowid LIMIT 1").fetchone()

    def finish(self, book, number, text, method, error):
        with closing(self.books._connect()) as db, db:
            db.execute("""UPDATE pages SET text=?,method=?,error=?,status=?
                       WHERE book_id=? AND number=? AND status='pending'""",
                       (text, method, error, "failed" if error else "done", book, number))

    def status(self, book):
        with closing(self.books._connect()) as db, db:
            db.execute("BEGIN")
            counts = dict(db.execute("SELECT status,count(*) FROM pages WHERE book_id=? GROUP BY status", (book,)))
            if not counts:
                return None
            failed = [dict(row) for row in db.execute(
                "SELECT number,error FROM pages WHERE book_id=? AND status='failed' ORDER BY number", (book,))]
        total = sum(counts.values())
        done = counts.get("done", 0)
        attempted = done + len(failed)
        if counts.get("pending"):
            state = "processing" if attempted or self.active_book == book else "queued"
        else:
            state = "completed_with_errors" if failed else "completed"
        return dict(status=state, total_pages=total, completed_pages=done, failed_pages=failed,
                    percentage=100 * attempted // total)

    def retry(self, book, number):
        with closing(self.books._connect()) as db, db:
            if not db.execute("SELECT 1 FROM books WHERE id=?", (book,)).fetchone():
                return None
            return db.execute("""UPDATE pages SET status='pending',error=NULL WHERE book_id=?
                AND status='failed' AND (? IS NULL OR number=?)""", (book,number,number)).rowcount

    def search(self, query, limit, offset):
        with closing(self.books._connect()) as db:
            db.create_function("fold", 1, str.casefold)
            return [dict(row) for row in db.execute("""
                SELECT p.book_id,b.name AS book_name,p.number AS page_number,
                       substr(p.text,max(1,instr(fold(p.text),fold(?))-70),240) AS snippet
                FROM pages p JOIN books b ON b.id=p.book_id
                WHERE p.status='done' AND instr(fold(p.text),?)>0
                ORDER BY b.added_at,p.number LIMIT ? OFFSET ?""",(query,query.casefold(),limit,offset))]
