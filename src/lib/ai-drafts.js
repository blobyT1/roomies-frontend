import { chorePointOptions, shoppingPointOptions } from "./points.js";
import { isValidDate } from "./dates.js";
import { parseExpenseAmount } from "../routes/finances/amounts.js";

export const draftLabels = Object.freeze({ CHORE: "Aufgabe", SHOPPING: "Einkaufsartikel", EXPENSE: "Ausgabe" });
export const draftFieldLabels = Object.freeze({
  title: "Titel", name: "Artikelname", points: "Punkte", deadline: "Fälligkeit", quantity: "Menge",
  notes: "Notizen", amount: "CHF-Betrag", date: "Datum", createdByMemberId: "Erfasst von", memberIds: "Beteiligte",
});

export function isDraftType(type) {
  return typeof type === "string" && Object.hasOwn(draftLabels, type);
}

export function validateDraft(type, values, members = [], verifiedCreator) {
  const missingFields = [];
  function text(field, max, required = false) {
    const raw = values[field];
    if (raw == null && !required) return "";
    if (typeof raw !== "string" || raw.length > max || (required && !raw.trim())) {
      missingFields.push(field);
      return "";
    }
    return raw.trim();
  }
  function date(field, required = false) {
    const value = values[field];
    if (!required && (value == null || value === "")) return undefined;
    if (typeof value !== "string" || value.startsWith("0000-") || !isValidDate(value)) missingFields.push(field);
    return value;
  }
  function points(options) {
    if (!options.includes(values.points)) missingFields.push("points");
    return values.points;
  }

  const notes = text("notes", 1000);
  if (type === "CHORE") {
    return { missingFields, payload: {
      title: text("title", 120, true), points: points(chorePointOptions), deadline: date("deadline", true), notes,
    } };
  }
  if (type === "SHOPPING") {
    return { missingFields, payload: {
      name: text("name", 120, true), quantity: text("quantity", 80), points: points(shoppingPointOptions), notes,
    } };
  }

  const title = text("title", 120, true);
  const amountText = text("amount", 32, true);
  const parsed = parseExpenseAmount(amountText);
  if (!parsed && !missingFields.includes("amount")) missingFields.push("amount");
  const ids = new Set(members.map(({ id }) => id));
  const createdByMemberId = verifiedCreator ?? values.createdByMemberId;
  const memberIds = values.memberIds;
  if (!ids.has(createdByMemberId)) missingFields.push("createdByMemberId");
  if (!Array.isArray(memberIds) || !memberIds.length || memberIds.length > ids.size
      || new Set(memberIds).size !== memberIds.length || !memberIds.every((id) => ids.has(id))) {
    missingFields.push("memberIds");
  }
  return { missingFields, payload: {
    title, amount: parsed?.amount, date: date("date", true), deadline: date("deadline"), notes, createdByMemberId, memberIds,
  } };
}
