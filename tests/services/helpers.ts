import { ServiceError } from "../../src/server/services/errors.ts";

/** Fonksiyonun ServiceError verdiğini denetler ve hatayı döndürür. */
export function errorOf(run: () => unknown): ServiceError {
  try {
    run();
  } catch (error) {
    if (error instanceof ServiceError) return error;
    throw error;
  }
  throw new Error("ServiceError bekleniyordu, fonksiyon hata vermedi");
}

export const problemsOf = (run: () => unknown) => errorOf(run).problems;
