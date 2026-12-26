import { useState } from "react";
import { LegalDialog, LEGAL_TITLE } from "@/data/legal";

/**
 * Pied de page fin et permanent, présent sur toutes les pages.
 * Fond blanc, fine ligne de séparation en haut, calé en bas de l'écran.
 */
export function AppFooter({ en, compact = false }: { en: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <footer
        data-pdf-hide
        className={compact ? "home-legal" : "relative z-[40] w-full border-t border-border bg-white py-[19px] text-center print:hidden"}
      >
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={compact ? "home-legal-link" : "text-[0.7rem] !text-gray-500 underline transition-colors hover:!text-gray-800"}
        >
          {en ? "Legal notice, GDPR and terms of use" : compact ? "Mentions légales, RGPD et conditions d’utilisation" : LEGAL_TITLE}
        </button>
      </footer>
      <LegalDialog open={open} onClose={() => setOpen(false)} en={en} zIndex={100002} />
    </>
  );
}
