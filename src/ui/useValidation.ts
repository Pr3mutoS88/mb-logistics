import { useState } from "react";
import { useInventory } from "../state/InventoryContext";

/** Feldfehler und Formular-Zusammenfassungen für die Stammdaten-Formulare. */
export function useValidation() {
  const { setNotice } = useInventory();
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [validationSummary, setValidationSummary] = useState<Record<string, string>>({});
  function clearValidationField(field: string, form: string) {
    setValidationErrors((old) => {
      const next = { ...old };
      delete next[field];
      return next;
    });
    setValidationSummary((old) => {
      const next = { ...old };
      delete next[form];
      return next;
    });
  }
  function showValidation(form: string, errors: Record<string, string>) {
    setValidationErrors((old) => ({ ...old, ...errors }));
    const first = Object.keys(errors)[0];
    const message = errors[first];
    setValidationSummary((old) => ({ ...old, [form]: message }));
    setNotice(message);
    if (first)
      window.setTimeout(() => {
        const el = document.getElementById(first);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus();
      }, 0);
  }
  return {
    validationErrors,
    validationSummary,
    setValidationErrors,
    setValidationSummary,
    clearValidationField,
    showValidation,
  };
}
