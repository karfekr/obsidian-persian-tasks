import { expect, it } from "vitest";
import { isValidJournal, ownedByProfile, pathFor } from "../src/services";

const day = "2025-03-21";
const p = {
  name: "journal",
  folder: "Journal/[jYYYY]/[jMM]",
  format: "[Day] jDD YYYY-MM-DD",
  fa: true,
};

it("uses Calendar folder and filename modes and rejects mismatched calendars", () => {
  const path = "Journal/1404/01/Day 01 2025-03-21.md";
  expect(pathFor(p, day)).toBe(path);
  expect(ownedByProfile(p, path)).toBe(day);
  expect(ownedByProfile(p, path.replace("1404", "1403"))).toBeUndefined();
  expect(ownedByProfile(p, path.replace("Day 01", "Day 02"))).toBeUndefined();
});

it.each([
  ["Daily/[jYYYY]/[jMMMM]", "jDD", "Daily/1404/Farvardin/01.md"],
  ["Daily/[YYYY]/[MMM]", "D [on] DDDD", "Daily/2025/Mar/21 on Friday.md"],
  ["Daily/[jQQQQ]", "jYY-jM-jD", "Daily/Spring/04-1-1.md"],
  ["Daily/[YYYY]", "MM-DD", "Daily/2025/03-21.md"],
])("round trips %s %s", (folder, format, expected) => {
  const profile = { ...p, folder, format };
  expect(isValidJournal(profile, day)).toBe(true);
  expect(pathFor(profile, day)).toBe(expected);
  expect(ownedByProfile(profile, expected)).toBe(day);
});

it("matches Calendar's default first-Saturday rollover", () => {
  const profile = { ...p, format: "jDD-[W]ww" };
  expect(pathFor(profile, "2025-03-22")).toBe("Journal/1404/01/02-W01.md");
  expect(ownedByProfile(profile, pathFor(profile, day))).toBe(day);
});

it.each([
  ["../Daily", "YYYY-MM-DD"],
  ["Journal", "YYYY"],
  ["Daily", "jYYYY/jMM/jDD"],
  ["Daily", "[oops"],
  ["Daily", "YYYY-MM-DD.md"],
  ["Daily/[invalid]", "jDD"],
  ["Daily", "jYYYY-jMM-jDD HH:mm"],
  ["Daily/[HH]", "jYYYY-jMM-jDD"],
])("rejects %s %s", (folder, format) => {
  expect(isValidJournal({ ...p, folder, format }, day)).toBe(false);
});
