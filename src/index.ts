#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ── Types ─────────────────────────────────────────────────────────────

type ContractType = "nda" | "saas" | "employment" | "vendor" | "lease" | "partnership" | "consulting" | "licensing" | "distribution" | "loan";
type PartyRole = "buyer" | "seller" | "licensor" | "licensee" | "employer" | "employee" | "landlord" | "tenant" | "lender" | "borrower" | "vendor_party" | "client" | "partner_a" | "partner_b";
type Priority = "must_have" | "strong_preference" | "nice_to_have" | "concession_ready";
type RiskLevel = "critical" | "high" | "medium" | "low";
type Favorability = "strongly_favorable" | "favorable" | "neutral" | "unfavorable" | "strongly_unfavorable";
type MarkupAction = "accept" | "reject" | "modify" | "add" | "delete" | "flag_for_discussion";
type ClauseArea = "liability" | "indemnification" | "termination" | "ip_ownership" | "confidentiality" | "non_compete" | "payment" | "warranty" | "governing_law" | "dispute_resolution" | "force_majeure" | "assignment" | "data_protection" | "insurance" | "scope" | "term" | "renewal" | "compliance" | "audit_rights" | "limitation_of_liability" | "exclusivity" | "most_favored_nation" | "change_of_control" | "representations" | "remedies";

interface PlaybookItem {
  area: ClauseArea;
  displayName: string;
  priority: Priority;
  currentPosition: string;
  desiredPosition: string;
  redLine: string;
  fallbackPositions: string[];
  talkingPoints: string[];
  concessionValue: string;
}

interface CounterProposal {
  area: ClauseArea;
  displayName: string;
  originalLanguage: string;
  proposedLanguage: string;
  rationale: string;
  strengthOfPosition: number;
  alternativeOptions: string[];
}

interface LeveragePoint {
  area: ClauseArea;
  displayName: string;
  holder: "you" | "counterparty" | "balanced";
  strength: number;
  basis: string;
  exploitStrategy: string;
  risk: string;
}

interface DealDimension {
  dimension: string;
  score: number;
  maxScore: number;
  favorability: Favorability;
  keyFactors: string[];
  improvements: string[];
}

interface MarkupRecommendation {
  area: ClauseArea;
  displayName: string;
  action: MarkupAction;
  originalText: string;
  suggestedText: string;
  explanation: string;
  riskIfUnchanged: RiskLevel;
  negotiationDifficulty: number;
}

// ── Clause Configuration ─────────────────────────────────────────────

const CLAUSE_CONFIG: Record<ClauseArea, {
  displayName: string;
  keywords: string[];
  buyerFavorable: string[];
  sellerFavorable: string[];
  neutralMarkers: string[];
  marketStandard: string;
  negotiationWeight: number;
}> = {
  liability: {
    displayName: "Liability",
    keywords: ["liable", "liability", "responsible", "damages", "negligence", "fault", "gross negligence"],
    buyerFavorable: ["unlimited liability", "sole liability of provider", "strict liability", "liable for all damages"],
    sellerFavorable: ["limitation of liability", "cap on liability", "not liable for", "disclaim", "no liability for indirect"],
    neutralMarkers: ["mutual liability", "proportionate", "each party liable for its own"],
    marketStandard: "Mutual liability cap at 12 months of fees paid, with carve-outs for IP infringement, confidentiality breach, and indemnification obligations",
    negotiationWeight: 9,
  },
  indemnification: {
    displayName: "Indemnification",
    keywords: ["indemnif", "hold harmless", "defend", "indemnity", "third party claim"],
    buyerFavorable: ["broad indemnification by provider", "indemnify against all claims", "first dollar indemnification"],
    sellerFavorable: ["mutual indemnification", "limited indemnification", "cap on indemnity", "sole remedy"],
    neutralMarkers: ["mutual indemnification", "proportionate", "standard carve-outs"],
    marketStandard: "Mutual indemnification for IP infringement and confidentiality breach, with notice and cooperation requirements, capped at the liability cap",
    negotiationWeight: 8,
  },
  termination: {
    displayName: "Termination",
    keywords: ["terminat", "cancell", "exit", "wind down", "cure period", "notice of termination"],
    buyerFavorable: ["termination for convenience", "30 day notice", "immediate termination for breach", "pro-rata refund"],
    sellerFavorable: ["termination only for cause", "90 day notice", "no refund", "liquidated damages on early termination"],
    neutralMarkers: ["mutual termination rights", "30-60 day cure", "reasonable wind-down"],
    marketStandard: "Either party may terminate for convenience with 30-60 days notice; immediate termination for material breach with 30-day cure period; pro-rata refund of prepaid fees",
    negotiationWeight: 7,
  },
  ip_ownership: {
    displayName: "IP Ownership",
    keywords: ["intellectual property", "patent", "copyright", "trademark", "work product", "work for hire", "invention", "deliverable"],
    buyerFavorable: ["all ip vests in client", "work for hire", "full assignment", "including all derivative works"],
    sellerFavorable: ["provider retains all ip", "license only", "background ip excluded", "tools and methodologies remain provider's"],
    neutralMarkers: ["client owns deliverables", "provider retains background ip", "mutual license"],
    marketStandard: "Client owns custom deliverables; provider retains pre-existing IP and tools with broad license to client; both parties retain their background IP",
    negotiationWeight: 9,
  },
  confidentiality: {
    displayName: "Confidentiality",
    keywords: ["confidential", "non-disclosure", "nda", "proprietary", "trade secret", "sensitive"],
    buyerFavorable: ["perpetual confidentiality", "injunctive relief", "broad definition", "return and destroy"],
    sellerFavorable: ["2 year term", "narrow definition", "residual knowledge", "publicly available exception"],
    neutralMarkers: ["mutual confidentiality", "standard exceptions", "3-5 year term"],
    marketStandard: "Mutual confidentiality with standard carve-outs (public knowledge, independent development, prior possession, court order); 3-5 year term; return/destroy on termination",
    negotiationWeight: 5,
  },
  non_compete: {
    displayName: "Non-Compete / Non-Solicitation",
    keywords: ["non-compete", "noncompete", "non-solicitation", "restrictive covenant", "garden leave", "competitive"],
    buyerFavorable: ["broad non-compete", "worldwide", "3+ years", "includes affiliates"],
    sellerFavorable: ["narrow scope", "1 year", "limited geography", "direct competitors only", "with garden leave pay"],
    neutralMarkers: ["reasonable scope", "1-2 years", "relevant market only"],
    marketStandard: "12-24 months post-termination, limited to direct competitors in relevant geographic market, with compensation during restriction period",
    negotiationWeight: 7,
  },
  payment: {
    displayName: "Payment Terms",
    keywords: ["payment", "invoice", "fee", "price", "billing", "compensation", "net 30", "net 60", "late fee"],
    buyerFavorable: ["net 60", "net 90", "payment on acceptance", "right to withhold", "no late fees", "right to offset"],
    sellerFavorable: ["net 15", "prepaid", "advance payment", "2% late fee", "suspension for non-payment"],
    neutralMarkers: ["net 30", "1.5% late fee", "invoice within 30 days"],
    marketStandard: "Net 30 from receipt of accurate invoice; 1.5% monthly late fee; right to suspend services after 60 days past due; no right to offset disputed amounts",
    negotiationWeight: 6,
  },
  warranty: {
    displayName: "Warranties",
    keywords: ["warrant", "represent", "as-is", "no warranty", "fitness", "merchantab", "guarantee"],
    buyerFavorable: ["comprehensive warranty", "fitness for purpose", "merchantability", "warranty period 24+ months"],
    sellerFavorable: ["as-is", "no warranty", "disclaim all warranties", "sole remedy is re-performance"],
    neutralMarkers: ["limited warranty", "12 month period", "re-perform or refund"],
    marketStandard: "Services performed in professional and workmanlike manner; 12-month warranty period; sole remedy is re-performance or proportional refund",
    negotiationWeight: 6,
  },
  governing_law: {
    displayName: "Governing Law",
    keywords: ["governing law", "jurisdiction", "venue", "applicable law", "choice of law", "forum"],
    buyerFavorable: ["buyer's jurisdiction", "buyer's state law", "convenient forum"],
    sellerFavorable: ["seller's jurisdiction", "seller's state law", "exclusive jurisdiction"],
    neutralMarkers: ["Delaware", "New York", "neutral jurisdiction", "agreed jurisdiction"],
    marketStandard: "Governing law of the state where the larger/dominant party is headquartered, or a neutral state (Delaware, New York); exclusive jurisdiction in that state's courts",
    negotiationWeight: 3,
  },
  dispute_resolution: {
    displayName: "Dispute Resolution",
    keywords: ["arbitrat", "mediat", "dispute", "resolution", "adr", "binding arbitration"],
    buyerFavorable: ["litigation option", "jury trial preserved", "class action rights", "injunctive relief available"],
    sellerFavorable: ["mandatory arbitration", "waive jury trial", "waive class action", "confidential arbitration"],
    neutralMarkers: ["mediation first", "then arbitration", "3 arbitrator panel"],
    marketStandard: "Good-faith negotiation (30 days) → mediation (60 days) → binding arbitration (AAA/JAMS rules, single arbitrator for claims <$1M, 3-panel for larger); IP disputes may go directly to court for injunctive relief",
    negotiationWeight: 4,
  },
  force_majeure: {
    displayName: "Force Majeure",
    keywords: ["force majeure", "act of god", "pandemic", "unforeseeable", "beyond control", "natural disaster"],
    buyerFavorable: ["narrow force majeure", "payment obligations excluded", "right to terminate after 30 days"],
    sellerFavorable: ["broad force majeure", "includes labor disputes", "pandemic", "no obligation during event"],
    neutralMarkers: ["standard events", "mutual", "terminate after 90 days"],
    marketStandard: "Standard events (natural disaster, war, government action); pandemic included; payment obligations suspended but not excused; right to terminate if event continues 90+ days",
    negotiationWeight: 3,
  },
  assignment: {
    displayName: "Assignment",
    keywords: ["assign", "transfer", "delegate", "subcontract", "novation"],
    buyerFavorable: ["prior written consent required", "no assignment without approval", "right to reject subcontractors"],
    sellerFavorable: ["freely assignable", "assign to affiliates", "subcontract without notice"],
    neutralMarkers: ["consent not unreasonably withheld", "affiliate exception", "notice required"],
    marketStandard: "No assignment without prior written consent (not unreasonably withheld); exception for assignment to affiliates or in connection with merger/acquisition; subcontracting allowed with notice",
    negotiationWeight: 4,
  },
  data_protection: {
    displayName: "Data Protection",
    keywords: ["data protection", "gdpr", "ccpa", "personal data", "privacy", "data processing", "data breach", "dpa"],
    buyerFavorable: ["data controller rights", "breach notification 24h", "audit rights", "data deletion on termination", "no sub-processors without consent"],
    sellerFavorable: ["data processor only", "72h breach notification", "limited audit", "reasonable retention period", "general sub-processor consent"],
    neutralMarkers: ["GDPR compliant", "standard DPA", "48h notification", "annual audit"],
    marketStandard: "Standard DPA with GDPR/CCPA compliance; 72h breach notification; annual audit right; sub-processor list with 30-day objection window; data deletion within 90 days of termination",
    negotiationWeight: 7,
  },
  insurance: {
    displayName: "Insurance",
    keywords: ["insurance", "policy", "coverage", "carrier", "certificate", "additional insured", "e&o"],
    buyerFavorable: ["high minimums ($5M+)", "additional insured", "waiver of subrogation", "A-rated carrier"],
    sellerFavorable: ["reasonable minimums ($1M)", "standard coverage only", "no additional insured"],
    neutralMarkers: ["$1-2M GL", "$1-5M E&O", "certificate on request"],
    marketStandard: "$1-2M commercial general liability; $1-5M E&O/professional liability; workers compensation as required; certificates provided annually",
    negotiationWeight: 3,
  },
  scope: {
    displayName: "Scope of Work",
    keywords: ["scope", "deliverable", "service", "specification", "milestone", "acceptance", "performance"],
    buyerFavorable: ["detailed specifications", "acceptance testing", "re-do at no cost", "change orders at seller's expense"],
    sellerFavorable: ["reasonable efforts", "general description", "change orders billable", "deemed accepted after 10 days"],
    neutralMarkers: ["defined deliverables", "mutual change order process", "30 day acceptance"],
    marketStandard: "Detailed SOW with defined deliverables, milestones, and acceptance criteria; 30-day acceptance testing period; change orders via mutual written agreement with cost/timeline impact assessment",
    negotiationWeight: 6,
  },
  term: {
    displayName: "Term & Duration",
    keywords: ["term", "duration", "effective date", "commencement", "initial term", "period"],
    buyerFavorable: ["short initial term", "1 year", "month to month option", "no minimum commitment"],
    sellerFavorable: ["multi-year commitment", "3+ years", "minimum term", "early termination penalty"],
    neutralMarkers: ["1-2 year initial term", "annual renewal", "reasonable notice"],
    marketStandard: "12-24 month initial term with annual renewal options; 60-90 day non-renewal notice; no penalty for non-renewal",
    negotiationWeight: 5,
  },
  renewal: {
    displayName: "Renewal",
    keywords: ["renew", "renewal", "auto-renew", "extension", "option to extend"],
    buyerFavorable: ["opt-in renewal", "no auto-renew", "renewal at same terms", "cap on price increase"],
    sellerFavorable: ["auto-renew", "90 day cancellation notice", "price increase on renewal", "CPI adjustment"],
    neutralMarkers: ["auto-renew with 60 day opt-out", "3-5% annual increase cap"],
    marketStandard: "Auto-renewal for successive 12-month terms; 60-day non-renewal notice; price increases capped at 3-5% annually or CPI, whichever is lower",
    negotiationWeight: 5,
  },
  compliance: {
    displayName: "Regulatory Compliance",
    keywords: ["comply", "compliance", "regulatory", "law", "regulation", "anti-bribery", "fcpa", "sanctions"],
    buyerFavorable: ["full compliance representation", "right to audit compliance", "immediate notification of violations"],
    sellerFavorable: ["commercially reasonable compliance", "comply with applicable laws", "no compliance warranty"],
    neutralMarkers: ["mutual compliance obligations", "applicable laws", "industry standards"],
    marketStandard: "Both parties comply with all applicable laws and regulations; anti-bribery/FCPA representations; prompt notification of regulatory changes affecting the agreement",
    negotiationWeight: 4,
  },
  audit_rights: {
    displayName: "Audit Rights",
    keywords: ["audit", "inspect", "review", "access to records", "books and records", "examine"],
    buyerFavorable: ["unlimited audit rights", "at provider's expense", "surprise audits", "third-party auditors"],
    sellerFavorable: ["annual audit only", "at requester's expense", "30 day notice", "during business hours only"],
    neutralMarkers: ["annual audit with 30 day notice", "reasonable scope", "business hours"],
    marketStandard: "Annual audit right with 30-day advance written notice; during normal business hours; at auditing party's expense unless material non-compliance found; results kept confidential",
    negotiationWeight: 3,
  },
  limitation_of_liability: {
    displayName: "Limitation of Liability",
    keywords: ["limitation of liability", "cap", "aggregate liability", "maximum liability", "in no event", "total liability"],
    buyerFavorable: ["high cap", "no cap for IP/data breach", "broad carve-outs", "consequential damages included"],
    sellerFavorable: ["12 month cap", "no consequential damages", "narrow carve-outs", "exclusive remedy"],
    neutralMarkers: ["12 month fees cap", "standard carve-outs", "mutual cap"],
    marketStandard: "Aggregate liability capped at 12 months of fees paid/payable; exclusion of consequential damages except for IP infringement, confidentiality breach, and indemnification obligations",
    negotiationWeight: 9,
  },
  exclusivity: {
    displayName: "Exclusivity",
    keywords: ["exclusive", "sole provider", "preferred vendor", "right of first refusal"],
    buyerFavorable: ["non-exclusive", "multiple vendors allowed", "no exclusivity"],
    sellerFavorable: ["exclusive provider", "right of first refusal", "preferred vendor status"],
    neutralMarkers: ["non-exclusive with volume commitment", "preferred but not exclusive"],
    marketStandard: "Non-exclusive arrangement with volume-based pricing incentives; no right of first refusal unless significant minimum commitment",
    negotiationWeight: 5,
  },
  most_favored_nation: {
    displayName: "Most Favored Nation",
    keywords: ["most favored", "mfn", "best price", "price parity", "pricing guarantee"],
    buyerFavorable: ["broad MFN", "best price guarantee", "retroactive adjustment", "includes affiliates"],
    sellerFavorable: ["no MFN", "comparable terms only", "similar volume/scope"],
    neutralMarkers: ["MFN for comparable deals", "annual review"],
    marketStandard: "MFN pricing for comparable scope, volume, and term length; annual benchmarking; adjustments prospective, not retroactive",
    negotiationWeight: 4,
  },
  change_of_control: {
    displayName: "Change of Control",
    keywords: ["change of control", "merger", "acquisition", "sale of assets", "controlling interest"],
    buyerFavorable: ["right to terminate on change of control", "consent required", "data migration assistance"],
    sellerFavorable: ["no change of control restriction", "freely assignable on acquisition", "obligations survive"],
    neutralMarkers: ["notice of change of control", "60 day termination option", "transition assistance"],
    marketStandard: "Written notice of change of control within 30 days; non-assigning party has 60-day termination right if acquiring entity is a direct competitor; transition assistance for 90 days",
    negotiationWeight: 4,
  },
  representations: {
    displayName: "Representations & Warranties",
    keywords: ["represent", "represent and warrant", "certif", "attest", "covenant"],
    buyerFavorable: ["broad representations", "survival period 3+ years", "knowledge of all parties"],
    sellerFavorable: ["narrow representations", "knowledge-qualified", "12 month survival", "material qualifier"],
    neutralMarkers: ["standard representations", "18-24 month survival", "mutual reps"],
    marketStandard: "Standard mutual representations (authority, no conflict, compliance with laws); knowledge-qualified where appropriate; 18-24 month survival period post-termination",
    negotiationWeight: 5,
  },
  remedies: {
    displayName: "Remedies",
    keywords: ["remed", "cure", "damages", "specific performance", "injunctive", "liquidated damages"],
    buyerFavorable: ["all remedies available", "specific performance", "injunctive relief without bond", "consequential damages"],
    sellerFavorable: ["sole remedy", "re-performance or refund", "no specific performance", "liquidated damages cap"],
    neutralMarkers: ["cumulative remedies", "cure period before remedies", "reasonable notice"],
    marketStandard: "Cumulative remedies (not exclusive); 30-day cure period for material breach; injunctive relief available for IP/confidentiality breach without need to post bond",
    negotiationWeight: 6,
  },
};

// ── Role-Based Defaults ──────────────────────────────────────────────

const ROLE_PRIORITIES: Record<PartyRole, Partial<Record<ClauseArea, Priority>>> = {
  buyer: {
    limitation_of_liability: "must_have",
    indemnification: "must_have",
    termination: "strong_preference",
    data_protection: "must_have",
    warranty: "strong_preference",
    payment: "nice_to_have",
    ip_ownership: "strong_preference",
    scope: "must_have",
    audit_rights: "nice_to_have",
  },
  seller: {
    limitation_of_liability: "must_have",
    payment: "must_have",
    ip_ownership: "must_have",
    warranty: "strong_preference",
    termination: "strong_preference",
    scope: "strong_preference",
    indemnification: "nice_to_have",
  },
  licensor: {
    ip_ownership: "must_have",
    payment: "must_have",
    exclusivity: "strong_preference",
    audit_rights: "strong_preference",
    limitation_of_liability: "must_have",
    termination: "strong_preference",
  },
  licensee: {
    ip_ownership: "must_have",
    scope: "must_have",
    warranty: "strong_preference",
    limitation_of_liability: "must_have",
    renewal: "strong_preference",
    most_favored_nation: "nice_to_have",
  },
  employer: {
    ip_ownership: "must_have",
    non_compete: "must_have",
    confidentiality: "must_have",
    termination: "strong_preference",
    compliance: "strong_preference",
  },
  employee: {
    non_compete: "must_have",
    termination: "must_have",
    payment: "must_have",
    ip_ownership: "strong_preference",
    scope: "strong_preference",
  },
  landlord: {
    payment: "must_have",
    term: "must_have",
    insurance: "must_have",
    assignment: "strong_preference",
    compliance: "strong_preference",
  },
  tenant: {
    payment: "strong_preference",
    termination: "must_have",
    renewal: "must_have",
    assignment: "strong_preference",
    scope: "strong_preference",
    force_majeure: "nice_to_have",
  },
  lender: {
    payment: "must_have",
    representations: "must_have",
    compliance: "must_have",
    remedies: "must_have",
    audit_rights: "strong_preference",
    change_of_control: "strong_preference",
  },
  borrower: {
    payment: "strong_preference",
    limitation_of_liability: "must_have",
    termination: "strong_preference",
    force_majeure: "strong_preference",
    representations: "nice_to_have",
  },
  vendor_party: {
    payment: "must_have",
    limitation_of_liability: "must_have",
    ip_ownership: "must_have",
    scope: "strong_preference",
    warranty: "strong_preference",
    indemnification: "strong_preference",
  },
  client: {
    scope: "must_have",
    warranty: "must_have",
    indemnification: "must_have",
    data_protection: "must_have",
    termination: "strong_preference",
    limitation_of_liability: "strong_preference",
    audit_rights: "nice_to_have",
  },
  partner_a: {
    ip_ownership: "must_have",
    payment: "must_have",
    termination: "strong_preference",
    change_of_control: "strong_preference",
    non_compete: "strong_preference",
    dispute_resolution: "strong_preference",
  },
  partner_b: {
    ip_ownership: "must_have",
    payment: "must_have",
    termination: "strong_preference",
    change_of_control: "strong_preference",
    non_compete: "strong_preference",
    dispute_resolution: "strong_preference",
  },
};

// ── Analysis Functions ───────────────────────────────────────────────

function detectClauseAreas(text: string): Map<ClauseArea, string[]> {
  const lower = text.toLowerCase();
  const found = new Map<ClauseArea, string[]>();

  for (const [area, config] of Object.entries(CLAUSE_CONFIG)) {
    const matchedKeywords = config.keywords.filter((kw) => lower.includes(kw));
    if (matchedKeywords.length > 0) {
      found.set(area as ClauseArea, matchedKeywords);
    }
  }

  return found;
}

function extractRelevantText(fullText: string, keywords: string[], maxSentences: number = 3): string {
  const sentences = fullText.split(/[.;]\s+/).map((s) => s.trim()).filter((s) => s.length > 15);
  const matched: string[] = [];

  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();
    if (keywords.some((kw) => lower.includes(kw))) {
      matched.push(sentence);
      if (matched.length >= maxSentences) break;
    }
  }

  return matched.length > 0 ? matched.join(". ") + "." : "";
}

function assessFavorability(text: string, area: ClauseArea, role: PartyRole): Favorability {
  const config = CLAUSE_CONFIG[area];
  const lower = text.toLowerCase();

  const isBuyerSide = ["buyer", "client", "licensee", "employee", "tenant", "borrower"].includes(role);
  const favorable = isBuyerSide ? config.buyerFavorable : config.sellerFavorable;
  const unfavorable = isBuyerSide ? config.sellerFavorable : config.buyerFavorable;

  const favorableHits = favorable.filter((p) => lower.includes(p.toLowerCase())).length;
  const unfavorableHits = unfavorable.filter((p) => lower.includes(p.toLowerCase())).length;
  const neutralHits = config.neutralMarkers.filter((p) => lower.includes(p.toLowerCase())).length;

  const net = favorableHits - unfavorableHits;

  if (net >= 2) return "strongly_favorable";
  if (net === 1) return "favorable";
  if (net === -1) return "unfavorable";
  if (net <= -2) return "strongly_unfavorable";
  if (neutralHits > 0) return "neutral";
  return "neutral";
}

function determineLeverageHolder(text: string, area: ClauseArea): "you" | "counterparty" | "balanced" {
  const config = CLAUSE_CONFIG[area];
  const lower = text.toLowerCase();

  const buyerSignals = config.buyerFavorable.filter((p) => lower.includes(p.toLowerCase())).length;
  const sellerSignals = config.sellerFavorable.filter((p) => lower.includes(p.toLowerCase())).length;

  if (buyerSignals > sellerSignals + 1) return "you";
  if (sellerSignals > buyerSignals + 1) return "counterparty";
  return "balanced";
}

function generateCounterLanguage(area: ClauseArea, currentText: string, role: PartyRole): string {
  const config = CLAUSE_CONFIG[area];
  const isBuyerSide = ["buyer", "client", "licensee", "employee", "tenant", "borrower"].includes(role);

  const templates: Record<string, { buyer: string; seller: string }> = {
    liability: {
      buyer: "Provider shall be liable for all direct damages arising from its breach of this Agreement, negligence, or willful misconduct, without limitation.",
      seller: "In no event shall either party's aggregate liability exceed the total fees paid or payable under this Agreement during the twelve (12) month period preceding the claim, except for obligations arising from indemnification, confidentiality breach, or IP infringement.",
    },
    indemnification: {
      buyer: "Provider shall indemnify, defend, and hold harmless Client from and against any and all claims, damages, losses, costs, and expenses (including reasonable attorney's fees) arising from Provider's breach of this Agreement, negligence, willful misconduct, or infringement of third-party intellectual property rights.",
      seller: "Each party shall indemnify the other party from third-party claims arising from (a) the indemnifying party's breach of this Agreement, (b) the indemnifying party's negligence or willful misconduct, and (c) infringement of third-party IP rights by materials provided by the indemnifying party. Indemnification obligations are subject to the limitation of liability set forth herein.",
    },
    termination: {
      buyer: "Either party may terminate this Agreement for convenience upon thirty (30) days' prior written notice. Client may terminate immediately upon Provider's material breach that remains uncured for fifteen (15) days after written notice. Upon termination, Provider shall refund any prepaid fees for the unused portion of the term.",
      seller: "Either party may terminate this Agreement for material breach that remains uncured for thirty (30) days after written notice. Termination for convenience requires sixty (60) days' prior written notice. Fees for the current term are non-refundable; however, Provider shall continue to perform services through the end of the notice period.",
    },
    ip_ownership: {
      buyer: "All deliverables, work product, and custom developments created by Provider specifically for Client under this Agreement shall be the exclusive property of Client. Provider hereby assigns all rights, title, and interest in such deliverables to Client. Provider retains ownership of its pre-existing intellectual property and general tools, methodologies, and know-how, with a non-exclusive license to Client to use such materials as embedded in the deliverables.",
      seller: "Provider retains all rights, title, and interest in its intellectual property, including all pre-existing materials, tools, methodologies, and general know-how. Client receives a non-exclusive, perpetual, worldwide license to use the deliverables for Client's internal business purposes. Custom configurations and adaptations are licensed, not assigned.",
    },
    payment: {
      buyer: "Client shall pay undisputed invoices within sixty (60) days of receipt. Client may withhold payment for any amounts in good faith dispute, provided Client notifies Provider in writing within fifteen (15) days of invoice receipt. No late fees shall accrue on disputed amounts during the resolution period.",
      seller: "Client shall pay all invoices within thirty (30) days of invoice date. Late payments shall accrue interest at the lesser of 1.5% per month or the maximum rate permitted by law. Provider may suspend services upon fifteen (15) days' written notice if any undisputed amount remains unpaid for sixty (60) or more days.",
    },
    limitation_of_liability: {
      buyer: "Provider's aggregate liability shall not exceed three times (3x) the total fees paid or payable during the twelve (12) months preceding the event giving rise to the claim. The foregoing limitation shall not apply to Provider's obligations for indemnification, confidentiality breach, data protection violations, IP infringement, or gross negligence/willful misconduct.",
      seller: "Neither party's aggregate liability under this Agreement shall exceed the total fees paid or payable during the twelve (12) month period immediately preceding the event giving rise to the claim. In no event shall either party be liable for indirect, incidental, special, consequential, or punitive damages, including lost profits or lost data, regardless of the theory of liability.",
    },
    data_protection: {
      buyer: "Provider shall implement and maintain industry-standard security measures to protect Client's data. Provider shall notify Client within twenty-four (24) hours of discovering any data breach or security incident affecting Client data. Provider shall not engage sub-processors without Client's prior written consent. Upon termination, Provider shall delete all Client data within thirty (30) days and certify such deletion in writing.",
      seller: "Provider shall implement commercially reasonable security measures consistent with industry standards (SOC 2 Type II or equivalent). Provider shall notify Client within seventy-two (72) hours of confirming a data breach materially affecting Client data. Provider maintains a list of approved sub-processors, available upon request, and shall provide thirty (30) days' notice before engaging new sub-processors.",
    },
    warranty: {
      buyer: "Provider represents and warrants that (a) all services shall be performed in a professional and workmanlike manner consistent with industry standards, (b) deliverables shall conform to the specifications set forth in the applicable SOW for a period of twelve (12) months, and (c) Provider has the right and authority to provide the services and grant the licenses contemplated herein.",
      seller: "Provider warrants that services shall be performed in a professional and workmanlike manner. Client's sole remedy for breach of this warranty is re-performance of the non-conforming services at no additional charge. All other warranties, express or implied, including warranties of merchantability and fitness for a particular purpose, are expressly disclaimed.",
    },
    non_compete: {
      buyer: "During the term and for a period of twenty-four (24) months following termination, Provider shall not directly or indirectly engage in any business that competes with Client's business within the territory defined in Exhibit A. Provider shall not solicit or hire any of Client's employees or contractors during the restriction period.",
      seller: "During the term and for a period of twelve (12) months following termination, neither party shall directly solicit for employment any employee of the other party who was materially involved in the performance of this Agreement. This restriction does not apply to general recruitment advertising not specifically targeted at the other party's employees.",
    },
    scope: {
      buyer: "Provider shall deliver all services and deliverables described in the Statement of Work in accordance with the specifications, timelines, and acceptance criteria set forth therein. Any changes to scope require mutual written agreement via a change order that specifies the impact on fees, timeline, and deliverables.",
      seller: "Provider shall use commercially reasonable efforts to deliver the services described in the Statement of Work. Deliverables shall be deemed accepted if Client does not provide written notice of non-conformity within ten (10) business days of delivery. Scope changes are subject to mutual agreement and may require additional fees and adjusted timelines.",
    },
  };

  const areaKey = area as string;
  if (areaKey in templates) {
    const t = templates[areaKey] as { buyer: string; seller: string };
    return isBuyerSide ? t.buyer : t.seller;
  }

  return `[Suggested ${config.displayName} language for ${role} position — customize based on specific deal context and market standard: ${config.marketStandard}]`;
}

function riskLevelFromFavorability(fav: Favorability): RiskLevel {
  switch (fav) {
    case "strongly_unfavorable": return "critical";
    case "unfavorable": return "high";
    case "neutral": return "medium";
    case "favorable": return "low";
    case "strongly_favorable": return "low";
  }
}

function favorabilityToScore(fav: Favorability): number {
  switch (fav) {
    case "strongly_favorable": return 10;
    case "favorable": return 8;
    case "neutral": return 5;
    case "unfavorable": return 3;
    case "strongly_unfavorable": return 1;
  }
}

function formatPlaybook(items: PlaybookItem[]): string {
  const mustHaves = items.filter((i) => i.priority === "must_have");
  const strongPrefs = items.filter((i) => i.priority === "strong_preference");
  const niceToHaves = items.filter((i) => i.priority === "nice_to_have");
  const concessions = items.filter((i) => i.priority === "concession_ready");

  let out = "# NEGOTIATION PLAYBOOK\n\n";

  if (mustHaves.length > 0) {
    out += "## MUST-HAVE (Non-Negotiable)\n\n";
    for (const item of mustHaves) {
      out += `### ${item.displayName}\n`;
      out += `**Current:** ${item.currentPosition}\n`;
      out += `**Target:** ${item.desiredPosition}\n`;
      out += `**Red Line:** ${item.redLine}\n`;
      out += `**Fallback Positions:**\n${item.fallbackPositions.map((f) => `  - ${f}`).join("\n")}\n`;
      out += `**Talking Points:**\n${item.talkingPoints.map((t) => `  - ${t}`).join("\n")}\n\n`;
    }
  }

  if (strongPrefs.length > 0) {
    out += "## STRONG PREFERENCE (Push Hard)\n\n";
    for (const item of strongPrefs) {
      out += `### ${item.displayName}\n`;
      out += `**Current:** ${item.currentPosition}\n`;
      out += `**Target:** ${item.desiredPosition}\n`;
      out += `**Fallback Positions:**\n${item.fallbackPositions.map((f) => `  - ${f}`).join("\n")}\n`;
      out += `**Talking Points:**\n${item.talkingPoints.map((t) => `  - ${t}`).join("\n")}\n\n`;
    }
  }

  if (niceToHaves.length > 0) {
    out += "## NICE-TO-HAVE (Pursue If Possible)\n\n";
    for (const item of niceToHaves) {
      out += `### ${item.displayName}\n`;
      out += `**Current:** ${item.currentPosition}\n`;
      out += `**Target:** ${item.desiredPosition}\n\n`;
    }
  }

  if (concessions.length > 0) {
    out += "## CONCESSION-READY (Trade Away Strategically)\n\n";
    for (const item of concessions) {
      out += `### ${item.displayName}\n`;
      out += `**Current:** ${item.currentPosition}\n`;
      out += `**Concession Value:** ${item.concessionValue}\n\n`;
    }
  }

  return out;
}

function formatCounterProposals(proposals: CounterProposal[]): string {
  let out = "# COUNTER-PROPOSALS\n\n";

  for (const p of proposals.sort((a, b) => b.strengthOfPosition - a.strengthOfPosition)) {
    out += `## ${p.displayName}\n`;
    out += `**Strength of Position:** ${"*".repeat(p.strengthOfPosition)}/5\n\n`;
    out += `**Original Language:**\n> ${p.originalLanguage}\n\n`;
    out += `**Proposed Language:**\n> ${p.proposedLanguage}\n\n`;
    out += `**Rationale:** ${p.rationale}\n\n`;
    if (p.alternativeOptions.length > 0) {
      out += `**Alternative Options:**\n${p.alternativeOptions.map((a) => `  - ${a}`).join("\n")}\n`;
    }
    out += "\n---\n\n";
  }

  return out;
}

function formatLeverage(points: LeveragePoint[]): string {
  const yours = points.filter((p) => p.holder === "you");
  const theirs = points.filter((p) => p.holder === "counterparty");
  const balanced = points.filter((p) => p.holder === "balanced");

  let out = "# LEVERAGE MAP\n\n";

  const overallStrength = points.reduce((sum, p) => sum + (p.holder === "you" ? p.strength : p.holder === "counterparty" ? -p.strength : 0), 0);
  out += `**Overall Negotiation Position:** ${overallStrength > 3 ? "STRONG" : overallStrength > 0 ? "MODERATE" : overallStrength > -3 ? "BALANCED" : "WEAK"} (net score: ${overallStrength})\n\n`;

  if (yours.length > 0) {
    out += "## YOUR LEVERAGE POINTS\n\n";
    for (const p of yours.sort((a, b) => b.strength - a.strength)) {
      out += `### ${p.displayName} (Strength: ${p.strength}/5)\n`;
      out += `**Basis:** ${p.basis}\n`;
      out += `**Exploit Strategy:** ${p.exploitStrategy}\n`;
      out += `**Risk:** ${p.risk}\n\n`;
    }
  }

  if (theirs.length > 0) {
    out += "## COUNTERPARTY LEVERAGE\n\n";
    for (const p of theirs.sort((a, b) => b.strength - a.strength)) {
      out += `### ${p.displayName} (Strength: ${p.strength}/5)\n`;
      out += `**Basis:** ${p.basis}\n`;
      out += `**Counter-Strategy:** ${p.exploitStrategy}\n`;
      out += `**Risk if conceded:** ${p.risk}\n\n`;
    }
  }

  if (balanced.length > 0) {
    out += "## BALANCED / NEUTRAL AREAS\n\n";
    for (const p of balanced) {
      out += `- **${p.displayName}:** ${p.basis}\n`;
    }
    out += "\n";
  }

  return out;
}

function formatDealScore(dimensions: DealDimension[], overallScore: number): string {
  let out = "# DEAL SCORECARD\n\n";
  out += `**Overall Deal Score: ${overallScore}/100**\n\n`;

  const rating = overallScore >= 80 ? "EXCELLENT — Proceed with minor adjustments"
    : overallScore >= 65 ? "GOOD — Negotiate key terms before signing"
    : overallScore >= 50 ? "FAIR — Significant negotiation needed"
    : overallScore >= 35 ? "UNFAVORABLE — Major revisions required"
    : "POOR — Consider walking away or complete redraft";

  out += `**Rating:** ${rating}\n\n`;
  out += "| Dimension | Score | Favorability | Key Issues |\n";
  out += "|-----------|-------|-------------|------------|\n";

  for (const d of dimensions) {
    out += `| ${d.dimension} | ${d.score}/${d.maxScore} | ${d.favorability.replace(/_/g, " ")} | ${d.keyFactors.slice(0, 2).join("; ") || "—"} |\n`;
  }

  out += "\n## IMPROVEMENT PRIORITIES\n\n";
  const improvements = dimensions
    .filter((d) => d.improvements.length > 0)
    .sort((a, b) => a.score / a.maxScore - b.score / b.maxScore);

  for (const d of improvements.slice(0, 5)) {
    out += `### ${d.dimension}\n`;
    for (const imp of d.improvements) {
      out += `  - ${imp}\n`;
    }
    out += "\n";
  }

  return out;
}

function formatMarkup(recommendations: MarkupRecommendation[]): string {
  let out = "# MARKUP RECOMMENDATIONS\n\n";

  const critical = recommendations.filter((r) => r.riskIfUnchanged === "critical");
  const high = recommendations.filter((r) => r.riskIfUnchanged === "high");
  const medium = recommendations.filter((r) => r.riskIfUnchanged === "medium");
  const low = recommendations.filter((r) => r.riskIfUnchanged === "low");

  const actionCounts = {
    reject: recommendations.filter((r) => r.action === "reject").length,
    modify: recommendations.filter((r) => r.action === "modify").length,
    add: recommendations.filter((r) => r.action === "add").length,
    accept: recommendations.filter((r) => r.action === "accept").length,
    delete: recommendations.filter((r) => r.action === "delete").length,
    flag_for_discussion: recommendations.filter((r) => r.action === "flag_for_discussion").length,
  };

  out += `**Summary:** ${actionCounts.reject} reject | ${actionCounts.modify} modify | ${actionCounts.add} add | ${actionCounts.delete} delete | ${actionCounts.flag_for_discussion} discuss | ${actionCounts.accept} accept\n\n`;

  const renderGroup = (title: string, items: MarkupRecommendation[]) => {
    if (items.length === 0) return "";
    let section = `## ${title}\n\n`;
    for (const r of items) {
      section += `### ${r.displayName} — ${r.action.toUpperCase().replace(/_/g, " ")}\n`;
      section += `**Negotiation Difficulty:** ${"*".repeat(r.negotiationDifficulty)}/5\n\n`;
      if (r.originalText) {
        section += `**Current:**\n> ${r.originalText}\n\n`;
      }
      if (r.suggestedText) {
        section += `**Suggested:**\n> ${r.suggestedText}\n\n`;
      }
      section += `**Explanation:** ${r.explanation}\n\n`;
    }
    return section;
  };

  out += renderGroup("CRITICAL RISK (Must Address)", critical);
  out += renderGroup("HIGH RISK (Strongly Recommend)", high);
  out += renderGroup("MEDIUM RISK (Negotiate If Possible)", medium);
  out += renderGroup("LOW RISK (Consider)", low);

  return out;
}

// ── Server Setup ─────────────────────────────────────────────────────

const server = new McpServer({
  name: "contractiq-negotiate-mcp",
  version: "0.1.0",
});

// ── Tool: Generate Playbook ──────────────────────────────────────────

server.tool(
  "generate_playbook",
  "Generate a full negotiation playbook with priorities, red lines, fallback positions, and BATNA analysis based on contract text and your party role",
  {
    contractText: z.string().describe("Full contract text to analyze"),
    role: z.enum(["buyer", "seller", "licensor", "licensee", "employer", "employee", "landlord", "tenant", "lender", "borrower", "vendor_party", "client", "partner_a", "partner_b"]).describe("Your role/position in the contract"),
    contractType: z.enum(["nda", "saas", "employment", "vendor", "lease", "partnership", "consulting", "licensing", "distribution", "loan"]).describe("Type of contract"),
    priorities: z.array(z.string()).optional().describe("Optional specific areas you want to prioritize (e.g., 'payment', 'ip_ownership')"),
  },
  async ({ contractText, role, contractType, priorities }) => {
    const detectedAreas = detectClauseAreas(contractText);
    const rolePriorities = ROLE_PRIORITIES[role] || {};
    const items: PlaybookItem[] = [];

    for (const [area, keywords] of detectedAreas) {
      const config = CLAUSE_CONFIG[area];
      const relevantText = extractRelevantText(contractText, keywords);
      const favorability = assessFavorability(contractText, area, role);
      const isBuyerSide = ["buyer", "client", "licensee", "employee", "tenant", "borrower"].includes(role);

      let priority: Priority = rolePriorities[area] || "nice_to_have";
      if (priorities && priorities.includes(area)) {
        priority = "must_have";
      }
      if (favorability === "strongly_unfavorable" || favorability === "unfavorable") {
        if (priority === "nice_to_have") priority = "strong_preference";
      }

      const desiredPosition = isBuyerSide
        ? `Market-standard or better: ${config.marketStandard}`
        : `Market-standard: ${config.marketStandard}`;

      const redLine = priority === "must_have"
        ? `Will not proceed without acceptable ${config.displayName.toLowerCase()} terms. Current position is ${favorability.replace(/_/g, " ")}.`
        : `Prefer resolution but can accept market-standard fallback.`;

      const fallbackPositions = [
        `Accept market standard: ${config.marketStandard}`,
        `Propose mutual compromise with balanced risk allocation`,
        `Accept current terms with added protective carve-outs`,
      ];

      const talkingPoints = [
        `Industry standard for ${contractType} agreements is: ${config.marketStandard}`,
        `Current language on ${config.displayName.toLowerCase()} is ${favorability.replace(/_/g, " ")} to our position`,
      ];

      if (favorability === "strongly_unfavorable" || favorability === "unfavorable") {
        talkingPoints.push(`This clause significantly deviates from market norms — we need to bring it in line`);
        talkingPoints.push(`Comparable deals in this market typically include more balanced ${config.displayName.toLowerCase()} terms`);
      }

      items.push({
        area,
        displayName: config.displayName,
        priority,
        currentPosition: relevantText || `No specific ${config.displayName.toLowerCase()} language detected`,
        desiredPosition,
        redLine,
        fallbackPositions,
        talkingPoints,
        concessionValue: priority === "concession_ready" || priority === "nice_to_have"
          ? `Can trade ${config.displayName.toLowerCase()} concession for gains in higher-priority areas`
          : "Not recommended as a concession item",
      });
    }

    items.sort((a, b) => {
      const order: Record<Priority, number> = { must_have: 0, strong_preference: 1, nice_to_have: 2, concession_ready: 3 };
      return order[a.priority] - order[b.priority];
    });

    const result = formatPlaybook(items);

    return {
      content: [{ type: "text" as const, text: result }],
    };
  },
);

// ── Tool: Draft Counter-Proposals ────────────────────────────────────

server.tool(
  "draft_counter_proposals",
  "Generate counter-proposal language for specific contract clauses that shifts terms in your favor, with rationale and alternative options",
  {
    contractText: z.string().describe("Full contract text to analyze"),
    role: z.enum(["buyer", "seller", "licensor", "licensee", "employer", "employee", "landlord", "tenant", "lender", "borrower", "vendor_party", "client", "partner_a", "partner_b"]).describe("Your role/position in the contract"),
    targetAreas: z.array(z.string()).optional().describe("Specific clause areas to generate counter-proposals for (e.g., 'liability', 'payment'). If omitted, generates for all unfavorable clauses."),
  },
  async ({ contractText, role, targetAreas }) => {
    const detectedAreas = detectClauseAreas(contractText);
    const proposals: CounterProposal[] = [];

    for (const [area, keywords] of detectedAreas) {
      if (targetAreas && !targetAreas.includes(area)) continue;

      const config = CLAUSE_CONFIG[area];
      const relevantText = extractRelevantText(contractText, keywords);
      const favorability = assessFavorability(contractText, area, role);

      if (!targetAreas && (favorability === "strongly_favorable" || favorability === "favorable")) continue;

      const proposedLanguage = generateCounterLanguage(area, relevantText, role);

      const strengthOfPosition = favorability === "strongly_unfavorable" ? 2
        : favorability === "unfavorable" ? 3
        : favorability === "neutral" ? 4
        : 5;

      const rationale = favorability === "strongly_unfavorable"
        ? `Current ${config.displayName.toLowerCase()} language is heavily tilted against your position. Market standard is: ${config.marketStandard}. Counter-proposal brings terms to a fair baseline.`
        : favorability === "unfavorable"
        ? `${config.displayName} terms deviate from market norms. Proposed language aligns with industry standard while protecting your interests.`
        : `${config.displayName} terms are market-standard but can be improved. Proposed language shifts the balance modestly in your favor.`;

      const alternativeOptions = [
        `Accept current language with added carve-outs for your key risk areas`,
        `Propose mutual compromise: split the difference on key terms`,
        `Accept but add sunset clause or periodic review trigger`,
      ];

      proposals.push({
        area,
        displayName: config.displayName,
        originalLanguage: relevantText || `No specific ${config.displayName.toLowerCase()} language detected in contract`,
        proposedLanguage,
        rationale,
        strengthOfPosition,
        alternativeOptions,
      });
    }

    const result = formatCounterProposals(proposals);

    return {
      content: [{ type: "text" as const, text: result }],
    };
  },
);

// ── Tool: Identify Leverage ──────────────────────────────────────────

server.tool(
  "identify_leverage",
  "Analyze contract to map leverage distribution — where you hold power, where the counterparty does, and how to exploit or counter each leverage point",
  {
    contractText: z.string().describe("Full contract text to analyze"),
    role: z.enum(["buyer", "seller", "licensor", "licensee", "employer", "employee", "landlord", "tenant", "lender", "borrower", "vendor_party", "client", "partner_a", "partner_b"]).describe("Your role/position in the contract"),
    context: z.string().optional().describe("Optional business context (e.g., 'sole-source vendor', 'competitive bid', 'renewal negotiation', 'high switching costs')"),
  },
  async ({ contractText, role, context }) => {
    const detectedAreas = detectClauseAreas(contractText);
    const points: LeveragePoint[] = [];
    const lower = contractText.toLowerCase();

    for (const [area, keywords] of detectedAreas) {
      const config = CLAUSE_CONFIG[area];
      const relevantText = extractRelevantText(contractText, keywords);
      const favorability = assessFavorability(contractText, area, role);
      const holder = determineLeverageHolder(contractText, area);

      let strength: number;
      if (holder === "you") {
        strength = favorability === "strongly_favorable" ? 5 : favorability === "favorable" ? 4 : 3;
      } else if (holder === "counterparty") {
        strength = favorability === "strongly_unfavorable" ? 5 : favorability === "unfavorable" ? 4 : 3;
      } else {
        strength = 2;
      }

      const adjustedHolder = holder === "balanced" ? "balanced" : holder;

      let exploitStrategy: string;
      if (adjustedHolder === "you") {
        exploitStrategy = `Use strong ${config.displayName.toLowerCase()} position to negotiate concessions in weaker areas. Current terms favor you — protect this position while trading for gains elsewhere.`;
      } else if (adjustedHolder === "counterparty") {
        exploitStrategy = `Counterparty holds leverage on ${config.displayName.toLowerCase()}. Counter by: (1) citing market standard (${config.marketStandard}), (2) linking to concessions you're offering in other areas, (3) proposing compromise language that splits the risk.`;
      } else {
        exploitStrategy = `${config.displayName} is balanced. Use as anchor point — maintain current position while negotiating harder on areas where you're disadvantaged.`;
      }

      const risk = adjustedHolder === "counterparty"
        ? `Accepting current ${config.displayName.toLowerCase()} terms creates ${riskLevelFromFavorability(favorability)} risk. Weight: ${config.negotiationWeight}/10 importance.`
        : `Low risk — current position is ${favorability.replace(/_/g, " ")}.`;

      points.push({
        area,
        displayName: config.displayName,
        holder: adjustedHolder,
        strength,
        basis: relevantText || `No specific language detected — defaulting to market norms`,
        exploitStrategy,
        risk,
      });
    }

    // Add contextual leverage if provided
    if (context) {
      const contextLower = context.toLowerCase();
      if (contextLower.includes("sole source") || contextLower.includes("sole-source")) {
        points.push({
          area: "scope",
          displayName: "Sole-Source Position (Contextual)",
          holder: "counterparty",
          strength: 4,
          basis: "Counterparty is sole-source provider — limited alternatives available",
          exploitStrategy: "Mitigate by: (1) establishing competitive alternatives for future terms, (2) negotiating benchmark/MFN clauses, (3) building in technology escrow and transition assistance",
          risk: "High dependency risk. Lock-in strengthens counterparty position over time.",
        });
      }
      if (contextLower.includes("competitive bid") || contextLower.includes("multiple vendors")) {
        points.push({
          area: "scope",
          displayName: "Competitive Bid Position (Contextual)",
          holder: "you",
          strength: 4,
          basis: "Multiple vendors competing for this deal — strong buyer leverage",
          exploitStrategy: "Leverage competitive tension across all terms. Reference alternative proposals without revealing specifics. Push hardest on pricing, liability, and IP before selecting finalist.",
          risk: "Low risk — maintain competitive pressure through final negotiations.",
        });
      }
      if (contextLower.includes("renewal")) {
        points.push({
          area: "renewal",
          displayName: "Renewal Leverage (Contextual)",
          holder: "balanced",
          strength: 3,
          basis: "Renewal negotiation — both parties have switching costs",
          exploitStrategy: "Use renewal as reset opportunity. Benchmark pricing against current market. Negotiate improved terms citing track record and volume growth. Lock in multi-year commitment only with meaningful discount.",
          risk: "Moderate risk — provider may have embedded lock-in through data/integrations.",
        });
      }
    }

    const result = formatLeverage(points);

    return {
      content: [{ type: "text" as const, text: result }],
    };
  },
);

// ── Tool: Score Deal ─────────────────────────────────────────────────

server.tool(
  "score_deal",
  "Score overall deal favorability across financial, risk, operational, and strategic dimensions with improvement recommendations",
  {
    contractText: z.string().describe("Full contract text to analyze"),
    role: z.enum(["buyer", "seller", "licensor", "licensee", "employer", "employee", "landlord", "tenant", "lender", "borrower", "vendor_party", "client", "partner_a", "partner_b"]).describe("Your role/position in the contract"),
    dealValue: z.string().optional().describe("Optional deal value/size for context (e.g., '$500K annual', '3-year $1.5M')"),
  },
  async ({ contractText, role, dealValue }) => {
    const detectedAreas = detectClauseAreas(contractText);
    const dimensions: DealDimension[] = [];

    // Financial dimension
    const financialAreas: ClauseArea[] = ["payment", "limitation_of_liability", "most_favored_nation", "exclusivity"];
    const financialScores = financialAreas
      .filter((a) => detectedAreas.has(a))
      .map((a) => ({ area: a, fav: assessFavorability(contractText, a, role), weight: CLAUSE_CONFIG[a].negotiationWeight }));

    const financialScore = financialScores.length > 0
      ? Math.round(financialScores.reduce((sum, s) => sum + favorabilityToScore(s.fav) * s.weight, 0) / financialScores.reduce((sum, s) => sum + s.weight, 0))
      : 5;

    dimensions.push({
      dimension: "Financial Terms",
      score: financialScore,
      maxScore: 10,
      favorability: financialScore >= 8 ? "strongly_favorable" : financialScore >= 6 ? "favorable" : financialScore >= 4 ? "neutral" : financialScore >= 2 ? "unfavorable" : "strongly_unfavorable",
      keyFactors: financialScores.map((s) => `${CLAUSE_CONFIG[s.area].displayName}: ${s.fav.replace(/_/g, " ")}`),
      improvements: financialScores.filter((s) => s.fav === "unfavorable" || s.fav === "strongly_unfavorable").map((s) => `Improve ${CLAUSE_CONFIG[s.area].displayName.toLowerCase()} — market standard: ${CLAUSE_CONFIG[s.area].marketStandard}`),
    });

    // Risk dimension
    const riskAreas: ClauseArea[] = ["liability", "indemnification", "limitation_of_liability", "warranty", "insurance", "representations", "remedies"];
    const riskScores = riskAreas
      .filter((a) => detectedAreas.has(a))
      .map((a) => ({ area: a, fav: assessFavorability(contractText, a, role), weight: CLAUSE_CONFIG[a].negotiationWeight }));

    const riskScore = riskScores.length > 0
      ? Math.round(riskScores.reduce((sum, s) => sum + favorabilityToScore(s.fav) * s.weight, 0) / riskScores.reduce((sum, s) => sum + s.weight, 0))
      : 5;

    dimensions.push({
      dimension: "Risk Allocation",
      score: riskScore,
      maxScore: 10,
      favorability: riskScore >= 8 ? "strongly_favorable" : riskScore >= 6 ? "favorable" : riskScore >= 4 ? "neutral" : riskScore >= 2 ? "unfavorable" : "strongly_unfavorable",
      keyFactors: riskScores.map((s) => `${CLAUSE_CONFIG[s.area].displayName}: ${s.fav.replace(/_/g, " ")}`),
      improvements: riskScores.filter((s) => s.fav === "unfavorable" || s.fav === "strongly_unfavorable").map((s) => `Address ${CLAUSE_CONFIG[s.area].displayName.toLowerCase()} risk — ${CLAUSE_CONFIG[s.area].marketStandard}`),
    });

    // Operational dimension
    const operationalAreas: ClauseArea[] = ["scope", "term", "renewal", "termination", "force_majeure", "compliance", "audit_rights"];
    const operationalScores = operationalAreas
      .filter((a) => detectedAreas.has(a))
      .map((a) => ({ area: a, fav: assessFavorability(contractText, a, role), weight: CLAUSE_CONFIG[a].negotiationWeight }));

    const operationalScore = operationalScores.length > 0
      ? Math.round(operationalScores.reduce((sum, s) => sum + favorabilityToScore(s.fav) * s.weight, 0) / operationalScores.reduce((sum, s) => sum + s.weight, 0))
      : 5;

    dimensions.push({
      dimension: "Operational Flexibility",
      score: operationalScore,
      maxScore: 10,
      favorability: operationalScore >= 8 ? "strongly_favorable" : operationalScore >= 6 ? "favorable" : operationalScore >= 4 ? "neutral" : operationalScore >= 2 ? "unfavorable" : "strongly_unfavorable",
      keyFactors: operationalScores.map((s) => `${CLAUSE_CONFIG[s.area].displayName}: ${s.fav.replace(/_/g, " ")}`),
      improvements: operationalScores.filter((s) => s.fav === "unfavorable" || s.fav === "strongly_unfavorable").map((s) => `Improve ${CLAUSE_CONFIG[s.area].displayName.toLowerCase()} flexibility — ${CLAUSE_CONFIG[s.area].marketStandard}`),
    });

    // Strategic dimension
    const strategicAreas: ClauseArea[] = ["ip_ownership", "non_compete", "exclusivity", "confidentiality", "data_protection", "change_of_control", "assignment"];
    const strategicScores = strategicAreas
      .filter((a) => detectedAreas.has(a))
      .map((a) => ({ area: a, fav: assessFavorability(contractText, a, role), weight: CLAUSE_CONFIG[a].negotiationWeight }));

    const strategicScore = strategicScores.length > 0
      ? Math.round(strategicScores.reduce((sum, s) => sum + favorabilityToScore(s.fav) * s.weight, 0) / strategicScores.reduce((sum, s) => sum + s.weight, 0))
      : 5;

    dimensions.push({
      dimension: "Strategic Position",
      score: strategicScore,
      maxScore: 10,
      favorability: strategicScore >= 8 ? "strongly_favorable" : strategicScore >= 6 ? "favorable" : strategicScore >= 4 ? "neutral" : strategicScore >= 2 ? "unfavorable" : "strongly_unfavorable",
      keyFactors: strategicScores.map((s) => `${CLAUSE_CONFIG[s.area].displayName}: ${s.fav.replace(/_/g, " ")}`),
      improvements: strategicScores.filter((s) => s.fav === "unfavorable" || s.fav === "strongly_unfavorable").map((s) => `Strengthen ${CLAUSE_CONFIG[s.area].displayName.toLowerCase()} position — ${CLAUSE_CONFIG[s.area].marketStandard}`),
    });

    // Overall score (weighted: risk = 30%, financial = 25%, operational = 25%, strategic = 20%)
    const overallScore = Math.round(
      (riskScore * 3 + financialScore * 2.5 + operationalScore * 2.5 + strategicScore * 2) * 10 / (3 + 2.5 + 2.5 + 2)
    ) / 10;

    const overall100 = Math.round(overallScore * 10);
    const result = formatDealScore(dimensions, overall100);

    return {
      content: [{ type: "text" as const, text: result }],
    };
  },
);

// ── Tool: Generate Markup ────────────────────────────────────────────

server.tool(
  "generate_markup",
  "Produce clause-by-clause markup recommendations with suggested edits, deletions, additions, and discussion flags — prioritized by risk level",
  {
    contractText: z.string().describe("Full contract text to analyze"),
    role: z.enum(["buyer", "seller", "licensor", "licensee", "employer", "employee", "landlord", "tenant", "lender", "borrower", "vendor_party", "client", "partner_a", "partner_b"]).describe("Your role/position in the contract"),
    contractType: z.enum(["nda", "saas", "employment", "vendor", "lease", "partnership", "consulting", "licensing", "distribution", "loan"]).describe("Type of contract"),
  },
  async ({ contractText, role, contractType }) => {
    const detectedAreas = detectClauseAreas(contractText);
    const recommendations: MarkupRecommendation[] = [];

    for (const [area, keywords] of detectedAreas) {
      const config = CLAUSE_CONFIG[area];
      const relevantText = extractRelevantText(contractText, keywords);
      const favorability = assessFavorability(contractText, area, role);

      let action: MarkupAction;
      let suggestedText: string;
      let explanation: string;
      let riskIfUnchanged: RiskLevel;

      if (favorability === "strongly_unfavorable") {
        action = "reject";
        suggestedText = generateCounterLanguage(area, relevantText, role);
        explanation = `Current ${config.displayName.toLowerCase()} language is heavily one-sided against your position. Reject and propose counter-language aligned with market standard.`;
        riskIfUnchanged = "critical";
      } else if (favorability === "unfavorable") {
        action = "modify";
        suggestedText = generateCounterLanguage(area, relevantText, role);
        explanation = `${config.displayName} terms deviate from market standard in ways unfavorable to your position. Modify to rebalance. Market standard: ${config.marketStandard}`;
        riskIfUnchanged = "high";
      } else if (favorability === "neutral") {
        action = "flag_for_discussion";
        suggestedText = "";
        explanation = `${config.displayName} terms are market-standard. Review for deal-specific considerations. Consider whether you can improve your position here without significant negotiation effort.`;
        riskIfUnchanged = "low";
      } else {
        action = "accept";
        suggestedText = "";
        explanation = `${config.displayName} terms are favorable to your position. Accept as-is.`;
        riskIfUnchanged = "low";
      }

      const negotiationDifficulty = Math.min(5, Math.max(1, Math.round(config.negotiationWeight / 2)));

      recommendations.push({
        area,
        displayName: config.displayName,
        action,
        originalText: relevantText || `No specific ${config.displayName.toLowerCase()} language detected`,
        suggestedText,
        explanation,
        riskIfUnchanged,
        negotiationDifficulty,
      });
    }

    // Check for missing critical clauses
    const allRequired = Object.keys(CLAUSE_CONFIG) as ClauseArea[];
    const criticalMissing: ClauseArea[] = ["limitation_of_liability", "data_protection", "termination", "indemnification"];

    for (const area of criticalMissing) {
      if (!detectedAreas.has(area)) {
        const config = CLAUSE_CONFIG[area];
        recommendations.push({
          area,
          displayName: config.displayName,
          action: "add",
          originalText: "",
          suggestedText: generateCounterLanguage(area, "", role),
          explanation: `No ${config.displayName.toLowerCase()} clause detected. This is a significant gap — add standard protective language. Market standard: ${config.marketStandard}`,
          riskIfUnchanged: "high",
          negotiationDifficulty: Math.min(5, Math.max(1, Math.round(config.negotiationWeight / 2))),
        });
      }
    }

    recommendations.sort((a, b) => {
      const riskOrder: Record<RiskLevel, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      return riskOrder[a.riskIfUnchanged] - riskOrder[b.riskIfUnchanged];
    });

    const result = formatMarkup(recommendations);

    return {
      content: [{ type: "text" as const, text: result }],
    };
  },
);

// ── Start Server ─────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
