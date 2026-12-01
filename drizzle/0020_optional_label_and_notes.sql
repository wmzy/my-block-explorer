-- Address annotations are ONE record: the former browser-private note is
-- now the nullable `note` on the same row, so a note-only annotation has
-- no label text. The API enforces "at least one of label/note".
ALTER TABLE "address_labels" ALTER COLUMN "label" DROP NOT NULL;
