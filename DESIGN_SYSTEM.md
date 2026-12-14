# Design system

## Source of truth

OpenDesignMD, `https://opendesignmd.com/api/designs.json`, inspected at project start.
The catalogue held 1186 entries. Airtable was present and was selected.

- Selected system: **airtable.com**
- Reference: `https://opendesignmd.com/designs/airtable`
- Category: productivity, light mode
- Reason: the product is a dense comparison surface, not a marketing page. Airtable's
  grammar is white canvas, dark ink, restrained display weights and full bleed signature
  surfaces that punctuate long scroll. That maps directly onto a decision result followed
  by a long comparison table.

Alternatives considered and rejected:

- `linear-app`: dark productivity grammar, but this is read by farmers on phones in
  daylight, and a dark canvas fights the requirement that sources stay legible.
- `stripe`: gradient mesh is core to that system, which is excluded here.
- `openai`: three colour system is too austere for a data table with five data classes.
- `notion`: similar density, but weaker signature surfaces for the winner block.

## Tokens implemented

Defined in `tailwind.config.ts` and `src/app/globals.css`.

### Colour

| Token | Value | Role |
| --- | --- | --- |
| canvas | `#FFFFFF` | page ground |
| surface-soft | `#FAF9F6` | table headers, quiet panels |
| surface-strong | `#F1EFE9` | unavailable chips |
| ink | `#14161A` | primary text, near black |
| body | `#494F57` | secondary text |
| muted | `#6B7178` | captions, metadata |
| hairline | `#E4E1D9` | 1px dividers, card borders |
| primary | `#14161A` | near black pill call to action |
| forest | `#1E4B39` | product identity, winner surface |
| cream | `#F4EDDF` | caveat panel |
| coral-soft | `#FBE9E4` | error surface |

Airtable's signature coral, forest and dark surfaces are used as full card surfaces, not
as small accents. MandiProof uses forest as its identity colour because the subject is
agricultural infrastructure. No Airtable brand asset, logo or copy is used.

### Typography

System sans stack with the Airtable fallback order. Display weights are 400 and 500
only. There is no 600 or 700 in body or display type.

| Token | Size | Weight | Use |
| --- | --- | --- | --- |
| display-lg | 40px | 400 | page headline |
| display-md | 32px | 400 | winner market name, section heads |
| title-lg | 24px | 400 | section titles |
| title-md | 20px | 400 | supporting lead |
| title-sm | 18px | 500 | market name in tables |
| label-md | 16px | 500 | form labels, row headings |
| body-md | 14px | 400 | body copy |
| caption | 13px | 500 | metadata, source lines |
| micro | 12px | 500 | data class chips |

Figures use `font-variant-numeric: tabular-nums` so columns of rupees align.

### Geometry

Radii 4, 8, 12, 16 and pill. Buttons are pills with a near black fill, matching the
system's primary call to action. Cards use a 1px hairline border, not a shadow. Shadows
appear nowhere.

Spacing follows a 4px base with `section` at 64px and `section-sm` at 40px.

## How the grammar is applied

- **Layout.** Content column capped at 1180px. Home is a two column split with the input
  on the left and the freshness panel on the right, mirroring the system's editorial
  rhythm of headline, supporting copy, breathing room.
- **Density.** Tables are the primary object. Header row on `surface-soft`, 1px row
  dividers, no zebra striping, numeric columns right aligned.
- **Hierarchy.** The winner is a single full bleed forest block with white type. It is the
  only saturated surface on the page, which is exactly how the reference uses signature
  cards.
- **Restraint.** No gradients, no glass, no glow, no blobs, no decorative animation, no
  emoji, no oversized hero. The largest element on the home page is the input, not a
  slogan.

## Product identity

Name: MandiProof. Wordmark is the name in `title-sm` next to a 24px forest square. The
square is a geometric mark, not a logo of any existing brand.

Copy voice: precise, declarative, no exclamation marks, no superlatives. "Best net
realization", "Why this market wins", "Data source", "Unavailable", "Insufficient
verified data".

No em dash and no en dash in user facing copy.

## Responsive behaviour

Mobile first. Comparison tables keep their header row and scroll horizontally inside a
bordered container rather than collapsing into cards, because collapsing destroys column
comparability. The market name column is sticky on the left so a farmer scrolling to the
net column still knows which market the row belongs to. The winner block stacks to one
column below 640px and the net realization remains the largest figure on screen.
