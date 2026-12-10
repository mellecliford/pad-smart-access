# Access card: security-document features (research note)

4 December 2026, Africa/Douala.

## Sources
* EU Council PRADO glossary of security-document terms (2022): guilloches and fine lines, microprint, rainbow colouring, see-through register, latent image, OVDs (holograms, Kinegram®, OVI, iridescent laminate), intaglio.
* AAMVA, *Design Principles and Guidelines for Secure DL/ID Cards*: ghost image, guilloche, latent image, microprint (≤ 0.3 mm), rainbow (split-duct) printing.
* ID card producers (IDSYS "Document Security Features"; IDENTA; ID Management "Card security"): iris/rainbow printing, fine-line backgrounds, ghost printing, UV ink, hot-stamped holograms and Kinegrams, laminate holograms.

## Features considered

| Feature (physical documents) | Used on the digital card? | How it is done here / why |
|---|---|---|
| Inked official stamp (cachet) | **Added** | Circular "PORT AUTONOME DE DOUALA ★ SÛRETÉ PORTUAIRE" rubber stamp with DPS, star and the issue date (Douala), worn-ink texture, rotated. Red on person and vehicle cards, blue on trucks. Front: beside the foil seal. Back: over the issuing-authority signature. |
| Hot-stamped foil / holographic seal | **Added** | 28-point foil starburst with rainbow foil that turns, kinegram lines, guilloche rings, "PAD / DPS / ★ CMR ★" and the server-derived seal code. Front and back. |
| Diffractive OVD / DOVID patch over the portrait | **Added** | Shield-shaped holographic patch overlapping the photo corner (person) and the driver photo (vehicle and truck). Makes photo substitution visible. |
| Transparent holographic stripe across the portrait | **Added (person)** | Diagonal rainbow stripe with "PAD ★ DPS ★ CMR" microprint across the photo frame. |
| Security thread (windowed) | **Added** | Holographic thread down the left margin, with windows and vertical "PAD★DPS★CMR" microprint. Front and back on all three cards. |
| Holographic laminate with a repeating emblem | **Added** | Rainbow stars, rings and Wouri waves repeated over the whole card, shifting colour. Front and back. |
| Rainbow (iris / split-duct) printing | **Added** | Background colour shifts gently top to bottom (blue–cream–green–pink on person cards, teal on vehicle cards, amber on truck cards). Microtext lines are printed in a rainbow gradient. |
| Optically variable ink (OVI) | **Added** | The class letter changes colour (P on person cards, V on vehicle cards). The truck "T" stays black on amber so it can be read from a distance. |
| Foil line under the header | **Added** | A thin rotating foil line along the bottom of the official header. |
| Ghost (secondary) portrait | **Added** | Grey, low-contrast copy of the holder photo behind the personal data (a silhouette if there is no photo). It is meant to be faint, as on driving licences. |
| Serial number in red | **Added** | "N° PAD-…" printed vertically in red in the right margin. |
| Signature of the issuing authority | **Added (back), editable** | Signature line and title with the official stamp beside it. Staff can change the name and title and upload a scanned signature in admin (fixed box, never over the stamp). The drawn signature is the fallback. |
| Class of access | **Added** | Letter and the word CLASS/CLASSE on every card (P, V, T, C, S). |
| Validity wording | **Per ticket** | The back states that ticket's own period: all day until midnight, several days 00:00 to 23:59, or hours with exact start and end. |
| Gates accepted | **Managed list** | Gates and checkpoints printed on the card come from the admin list (A0, A1, A2, A3 Bonabéri, B2 and any gate staff add). |
| National emblem photograph (local motif) | **Added** | The Wouri Mbéatoè photograph is now a clearly visible band (class row on the person card; band above the driver on vehicle and truck cards), with "MBÉATOÈ · LEPIDOPHTHALMUS TURNERANUS · WOURI · RIO DOS CAMARÕES" microprint. The drawn facing pair was later removed; only the photograph remains. |
| Guilloche, rosette, tread pattern, microtext, MRZ | Kept | Already on the card. |
| Kinegram / hologram tilt effect | **Simulated** | A screen cannot diffract light, so colour change and movement are shown with animation (it stops when the phone asks for reduced motion). The live clock and the server scan remain the real proof. |
| UV / infrared inks | Not used | Cannot be shown or checked on a phone screen. |
| Latent image (seen only when tilted) | Not used | A phone cannot detect tilt reliably without asking for motion-sensor permission. |
| Laser perforation, tactile relief, intaglio | Not used | Need physical media. |
| See-through register, watermark paper | Not used | Need paper or polycarbonate. |

## Why this suits a card shown on a phone
On a screen anyone can copy pixels, so none of these features proves authenticity alone. They help an agent *see quickly* that a card is a standard PAD card, and they make a crude edit (a pasted plate, a swapped photo, a changed date) stand out, because the edit breaks the stamp, the patch, the stripe or the ghost portrait. The real check stays on the server: signed PAD3 QR (bound to reference, validity window and plate), keyed security code, server-derived seal code, plate check, and the live clock.
