import { describe, expect, test } from "bun:test";
import {
  APPLIANCE_CATEGORIES,
  KITCHEN_CATEGORIES,
  defaultSelections,
  isProductCompatible,
  priceFor,
  productById,
  productsFor,
  selectionIssues,
  totalFor,
} from "./catalog";

describe("catalog pricing and MVP rules", () => {
  test("default kitchen selections total $0 and exclude appliances", () => {
    const defaults = defaultSelections("kitchen", "standard");
    expect(totalFor(defaults, "standard", "kitchen")).toBe(0);
    for (const cat of KITCHEN_CATEGORIES) {
      expect(APPLIANCE_CATEGORIES.has(cat.id)).toBe(false);
    }
    for (const key of Object.keys(defaults)) {
      expect(APPLIANCE_CATEGORIES.has(key)).toBe(false);
    }
  });

  test("appliances are ignored in totals and validation issues even if injected", () => {
    const selections = {
      ...defaultSelections("kitchen", "standard"),
      cabinets: "cab-galveston-36", // $9,675
      dishwasher: "dw-bosch",
      refrigerator: "ref-counter-depth",
    };
    expect(totalFor(selections, "standard", "kitchen")).toBe(9675);
    const issues = selectionIssues(selections, "standard");
    expect(issues.some((i) => APPLIANCE_CATEGORIES.has(i.category))).toBe(false);
  });

  test("room-scoped totals do not leak bathroom upgrades into kitchen totals", () => {
    const mixed = {
      ...defaultSelections("kitchen", "standard"),
      ...defaultSelections("bathroom"),
      cabinets: "cab-maddie-30", // $1,650 (kitchen)
      floorTile: "ft-marble", // $1,800 (bathroom)
    };
    expect(totalFor(mixed, "standard", "kitchen")).toBe(1650);
    expect(totalFor(mixed, "standard", "bathroom")).toBe(1800);
  });

  test("layout compatibility blocks alt1-only options on standard layout", () => {
    const altOnly = productsFor("kitchen", "extendedIslandCountertop", "alt1")[0];
    expect(altOnly).toBeDefined();
    if (!altOnly) return;
    const stdCompat = isProductCompatible(altOnly, defaultSelections("kitchen", "standard"), "standard");
    expect(stdCompat.ok).toBe(false);
    const altCompat = isProductCompatible(altOnly, defaultSelections("kitchen", "alt1"), "alt1");
    expect(altCompat.ok).toBe(true);
  });

  test("cabinet height changes update price for the same style", () => {
    const p30 = productById("cab-seacrest-30");
    const p36 = productById("cab-seacrest-36");
    const p42 = productById("cab-seacrest-42");
    expect(p30 && priceFor(p30, "standard")).toBe(0);
    expect(p36 && priceFor(p36, "standard")).toBe(725);
    expect(p42 && priceFor(p42, "standard")).toBe(1225);
  });
});