import { describe, expect, test } from "bun:test";
import { compareByJerseyNumber, jerseyNumValue, sortByJerseyNumber } from "./playerSort";

describe("jerseyNumValue", () => {
  test("parses numbers and numeric strings", () => {
    expect(jerseyNumValue(7)).toBe(7);
    expect(jerseyNumValue("10")).toBe(10);
    expect(jerseyNumValue(" 2 ")).toBe(2);
  });
  test("missing/invalid → null", () => {
    expect(jerseyNumValue(null)).toBeNull();
    expect(jerseyNumValue(undefined)).toBeNull();
    expect(jerseyNumValue("")).toBeNull();
    expect(jerseyNumValue("?")).toBeNull();
    expect(jerseyNumValue(0)).toBeNull();
  });
});

describe("sortByJerseyNumber", () => {
  test("orders 2, 7, 10, none (numeric, not lexicographic)", () => {
    const players = [
      { name: "Mario Rossi", number: 10 },
      { name: "Luca Bianchi", number: 2 },
      { name: "Paolo Verdi", number: 7 },
      { name: "Anna Neri", number: null },
    ];
    const sorted = sortByJerseyNumber(players, (p) => p.number, (p) => p.name);
    expect(sorted.map((p) => p.number)).toEqual([2, 7, 10, null]);
  });

  test("duplicate numbers fall back to surname", () => {
    const players = [
      { name: "Mario Rossi", number: 9 },
      { name: "Luca Bianchi", number: 9 },
      { name: "Paolo Verdi", number: 1 },
    ];
    const sorted = sortByJerseyNumber(players, (p) => p.number, (p) => p.name);
    expect(sorted.map((p) => p.name)).toEqual(["Paolo Verdi", "Luca Bianchi", "Mario Rossi"]);
  });

  test("players without number sort by surname among themselves, after numbered", () => {
    const players = [
      { name: "Mario Rossi", number: null },
      { name: "Luca Bianchi", number: null },
      { name: "Paolo Verdi", number: 5 },
    ];
    const sorted = sortByJerseyNumber(players, (p) => p.number, (p) => p.name);
    expect(sorted.map((p) => p.name)).toEqual(["Paolo Verdi", "Luca Bianchi", "Mario Rossi"]);
  });

  test("string numbers from inputs are handled", () => {
    expect(compareByJerseyNumber("10", "A B", "2", "C D")).toBeGreaterThan(0);
    expect(compareByJerseyNumber("?", "A B", "2", "C D")).toBeGreaterThan(0);
  });
});
