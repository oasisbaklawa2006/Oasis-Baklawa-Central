import { describe, expect, it } from "vitest";
import { formatJobQuantity, jobPackWeightKg, toGramPrecision } from "../jobQuantity";

const job = (assigned_qty: number | null, conversion?: unknown) => ({ assigned_qty, reservation: { order_conversion_v1: conversion } });
const halfKilo = { conversion_status: "CONFIRMED", primary_pack_net_weight_kg: "0.5" };

describe("job quantity", () => {
  it("shows packs and kilograms for an order job", () => {
    expect(formatJobQuantity(job(6, halfKilo))).toBe("12 packs (6 kg)");
    expect(formatJobQuantity(job(6, halfKilo), 0.5)).toBe("1 pack (0.5 kg)");
  });

  it("keeps the plain number when the unit is not known", () => {
    expect(formatJobQuantity({ assigned_qty: 40 })).toBe("40");
    expect(formatJobQuantity(job(null))).toBe("0");
    expect(jobPackWeightKg(job(1, { ...halfKilo, conversion_status: "PENDING" }))).toBeNull();
    expect(jobPackWeightKg(job(1, { ...halfKilo, primary_pack_net_weight_kg: 0 }))).toBeNull();
  });

  it("drops floating point dust", () => {
    expect(toGramPrecision(0.1 + 0.2)).toBe(0.3);
  });
});
