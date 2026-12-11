/**
 * Shared clinical date & time formatting helper.
 * Standardizes all displayed timestamps to Asia/Kuala_Lumpur (MYT) so
 * Dashboard, My Health, and Prediction History never disagree on patient times.
 */
export const CLINICAL_TIMEZONE = "Asia/Kuala_Lumpur";
export const CLINICAL_LOCALE = "en-MY";

export function formatClinicalDate(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Not recorded";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(CLINICAL_LOCALE, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: CLINICAL_TIMEZONE,
  });
}

export function formatClinicalDateTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Not recorded";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return (
    date.toLocaleString(CLINICAL_LOCALE, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: CLINICAL_TIMEZONE,
    }) + " MYT"
  );
}

export function formatClinicalTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(CLINICAL_LOCALE, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: CLINICAL_TIMEZONE,
  });
}
