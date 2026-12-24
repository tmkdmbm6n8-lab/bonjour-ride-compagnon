// Couleurs du formulaire Stripe : un seul bloc gris, comme l’app. Même réglage dans public/pay.html (iPhone et Android).
export const STRIPE_LOOK = { theme: "night", inputs: "condensed", labels: "floating",
  variables: { colorPrimary: "#ffffff", accessibleColorOnColorPrimary: "#000000", colorBackground: "#1a1a1d", colorText: "#ffffff", colorTextSecondary: "#a4a9b4", colorTextPlaceholder: "#8a8e98",
    iconColor: "#a4a9b4", colorDanger: "#ff5c5c", borderRadius: "16px", fontSizeBase: "16px", spacingUnit: "4.5px", fontFamily: '-apple-system, system-ui, "Segoe UI", Roboto, sans-serif' },
  rules: { ".Input": { border: "1px solid #2f2f33", boxShadow: "none" }, ".Input:focus": { border: "1px solid #ffffff", boxShadow: "none" }, ".Label": { color: "#a4a9b4", fontWeight: "500" },
    ".Tab": { border: "1px solid #2f2f33", boxShadow: "none" }, ".Tab--selected": { border: "1px solid #ffffff", boxShadow: "none" }, ".Block": { backgroundColor: "#141416", border: "1px solid #2f2f33", boxShadow: "none" },
    ".CheckboxInput": { backgroundColor: "#1a1a1d", border: "1px solid #4a4a50" }, ".CheckboxInput--checked": { backgroundColor: "#ffffff", border: "1px solid #ffffff" } } };

export const CARD_FORM = { layout: { type: "accordion", defaultCollapsed: false, radios: "never", spacedAccordionItems: false }, wallets: { applePay: "never", googlePay: "never", link: "auto" } };
