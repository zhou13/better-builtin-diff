import { z } from "zod";
import { reviewSchema, type Review } from "./review-target";

// Some providers replay only the prompt text after acknowledging a sent review.
export function reviewHistory() {
  let database: Promise<IDBDatabase> | undefined;
  function open() {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("better-builtin-diff.review-history", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("messages");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    return database;
  }
  return {
    async read(key: string): Promise<Review[]> {
      try {
        const db = await open();
        const value = await new Promise<unknown>((resolve, reject) => {
          const request = db.transaction("messages").objectStore("messages").get(key);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        return z.array(reviewSchema).safeParse(value).data ?? [];
      } catch {
        return [];
      }
    },
    async save(key: string, reviews: Review[]) {
      try {
        const db = await open();
        const tx = db.transaction("messages", "readwrite");
        tx.objectStore("messages").put(reviews, key);
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = tx.onerror = () => reject(tx.error);
        });
      } catch {
        // A browser can disable storage. Live attachments still supply their cards.
      }
    },
    close() {
      void database?.then(
        (db) => db.close(),
        () => {}
      );
    },
  };
}
