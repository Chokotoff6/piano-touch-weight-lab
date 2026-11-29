// Forme des données de pesée construites par la page Pesée (aucun appel réseau ici).
export type DiagnosticPayload = {
  user_fingerprint: string;
  marque: string;
  type_piano: string;
  modele: string;
  prefixe_lettre: string;
  numero_central: string;
  suffixe_lettre: string;
  annee_fabrication: number | null;
  country: string | null;
  city: string | null;
  zone_climatique: string;
  type_entretien: string;
  remarques: string;
  mesures_wa: string[];
  mesures_wd: string[];
};
