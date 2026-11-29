# DiaTwin Clinical Design System (`design.md`)

> Locked visual standard for Patient, Doctor, and Admin workspaces (Hallmark Floor compliant).

## 1. Color Tokens (`src/tokens.css`)
- **Ground & Surfaces:** `--clinical-ground` (`bg-clinical-ground`), `--clinical-surface` (`bg-clinical-surface`), `--clinical-subtle-bg` (`bg-clinical-subtleBg`).
- **Ink:** `--clinical-ink` (primary), `--clinical-ink-secondary` (body), `--clinical-ink-muted` (captions/labels).
- **Primary Signal:** `--clinical-primary` (clinical teal) across Doctor, Admin, and shared actions; `--clinical-accent` (clinical blue) for Patient self-service indicators.
- **Metabolic Status:** `--clinical-safe` (in-range 70–180 mg/dL), `--clinical-caution` (high >180 mg/dL), `--clinical-critical` (low <70 mg/dL or critical alert).
- **Rule:** No raw glossy gradients or ad-hoc purple/dark-navy shells; all workspaces share the same light clinical canvas.

## 2. Geometry (3 Radius Tiers)
- **Cards / Panels / Sidebars:** `rounded-2xl` (16px)
- **Buttons / Inputs / Dropdown items:** `rounded-xl` or `rounded-lg` (8–12px)
- **Status Pills / Badges / Avatars:** `rounded-full`

## 3. Typography & Legibility
- **Font Family:** `Plus Jakarta Sans` with system fallback.
- **Minimum Size:** `12px` (`text-xs`) across all labels, chart badges, table headers, and clinical metadata (zero `text-[8px]`–`text-[11px]` micro-text).
- **Timezone:** All clinical timestamps use `src/lib/dateFormat.ts` (`Asia/Kuala_Lumpur`, MYT) consistently across Overview, My Health, and Prediction History.

## 4. Navigation Chrome (Cross-Role Parity)
- **Left Sidebar:** Core role modules + bottom **Sign out** button across Doctor, Patient, and Admin.
- **Top-Right Header:** Status indicator, Doctor Notification Bell (red badge for pending approvals & high-risk glucose), and unified Profile Avatar dropdown (**My profile** + **Settings**).
