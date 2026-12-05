import { passwordValidationError } from "./password.ts";

Deno.test("accepts passwords that meet the shared policy", () => {
  if (passwordValidationError("BredPass123") !== null) {
    throw new Error("A valid password was rejected.");
  }
});

Deno.test("requires a password between 8 and 128 characters", () => {
  for (const password of ["Abc1234", "A".repeat(129)]) {
    if (passwordValidationError(password) !== "Password must be between 8 and 128 characters.") {
      throw new Error(`Incorrect length validation for a ${password.length}-character password.`);
    }
  }
  if (passwordValidationError("A".repeat(127) + "1") !== null) {
    throw new Error("A 128-character password was rejected.");
  }
});

Deno.test("requires both a letter and a number", () => {
  for (const password of ["lettersOnly", "12345678"]) {
    if (passwordValidationError(password) !== "Password must contain at least one letter and one number.") {
      throw new Error("Password composition validation returned an unexpected result.");
    }
  }
});

Deno.test("rejects non-string passwords", () => {
  if (passwordValidationError(null) !== "Password must be between 8 and 128 characters.") {
    throw new Error("A non-string password was not rejected.");
  }
});
