// The closed lists of the cars' numbers and names (ERRATA-v2 item 29, round 6), read by scrub.ts's fourth layer: a number
// right after a make or a model is that model's number ONLY when it is in its list below (« Mazda 3 », « RX 350 », « F-150 »,
// « Silverado 1500 »), never « any number after mazda » (« la mazda 4550 sommerled » is a civic number). Then ERRATA 26 (b):
// a year right before a make that is also a street of the region AND that make's model (« 2015 Ford F-150 », « 2015 Ford
// Escape ») is a car's year; a make alone after a year (« 1985 lincoln, sonnez fort ») is not. Then the tire and parts brands
// that are streets of the region (« 4 Cooper CS5 », « 2 General Altimax », « 2 Royal Purple »): a count of that brand only
// when one of its lines follows.
// Sources (the manufacturers' own model names, as their Canadian catalogues and the public model lists name them —
// Wikipedia's « List of Mazda / Ford / Lexus / Mercedes-Benz / BMW / Volvo / Peugeot / Porsche vehicles », the makers'
// press sites, Transport Canada's recall database model names): written from those lists, not fetched by the scrub (no
// outside call at run time). One word → its numbers or its lines, folded (lower case, no accent). A new model: add it here
// with its source; nothing else changes.
// Owner: the scrub (no import: plain data).

/** the numbers of a model, keyed by the word written right before the number (« mazda 3 », « cx 5 », « f 150 », « rx 350 »,
    « silverado 2500 », « c 300 », « bmw 328 »…). A single letter, « es » and « is » count only in capitals or with a dash
    (« F-150 », « C 300 », « IS 250 »: scrub.ts `modelNumber`; « à 3 », « it is 300 » are no model) */
export const MODEL_NUMBERS: Readonly<Record<string, string>> = {
  // Mazda: Mazda2, 3, 5, 6, 323, 626, 929; CX-3, 5, 7, 9, 30, 50, 70, 90; MX-3, 5, 6, 30; RX-7, RX-8 (+ Lexus RX below)
  mazda: '2 3 5 6 323 626 929',
  cx: '3 5 7 9 30 50 70 90',
  mx: '3 5 6 30',
  // Ford: F-100 … F-750, E-150 … E-450 (+ Mercedes E-Class below), Transit 150 / 250 / 350, Econoline 150 / 250 / 350
  f: '100 150 250 350 450 550 650 750',
  e: '150 250 350 450 200 220 240 250 280 300 320 350 400 420 430 450 500 550 43 53 55 63',
  transit: '150 250 350',
  econoline: '150 250 350',
  // pickups and vans by their weight class: Ram, Silverado, Sierra, Sprinter, Express, Savana, ProMaster; shop talk « Chevy
  // 2500 », « GMC 3500 », « Dodge 1500 »
  ram: '1500 2500 3500 4500 5500',
  silverado: '1500 2500 3500 4500 5500 6500',
  sierra: '1500 2500 3500',
  sprinter: '1500 2500 3500 4500',
  express: '1500 2500 3500 4500',
  savana: '1500 2500 3500 4500',
  promaster: '1500 2500 3500',
  chevrolet: '1500 2500 3500',
  chevy: '1500 2500 3500',
  gmc: '1500 2500 3500',
  dodge: '1500 2500 3500',
  // Lexus: ES, IS, GS, LS, GX, LX, NX, UX, RX, RC, LC, HS, CT, SC, RZ numbers
  es: '250 300 330 350',
  is: '200 250 300 350 500',
  gs: '300 350 400 430 450 460',
  ls: '400 430 460 500 600',
  gx: '460 470 550',
  lx: '450 470 570 600',
  nx: '200 250 300 350 450',
  ux: '200 250 300',
  rx: '7 8 300 330 350 400 450 500',
  rc: '200 300 350',
  lc: '500',
  hs: '250',
  ct: '200 4 5 6',
  sc: '300 400 430',
  rz: '300 450',
  // Mercedes-Benz classes (+ Volvo C / S / V, Audi Q / S, Infiniti G / Q / M, BMW M / X / Z, Genesis G, Cadillac CT / XT
  // where the same letter names them; Audi's A and BMW's i are written glued: « A4 », « i3 »)
  b: '200 250',
  c: '180 200 220 230 240 250 280 300 320 350 400 450 43 55 63 30 70',
  s: '320 350 400 420 430 450 500 550 560 580 600 63 65 40 60 70 80 90 3 4 5 6 7 8',
  g: '500 550 55 63 20 25 35 37 70 80 90 3 5 6 8',
  cla: '250 35 45',
  cls: '400 450 500 550 55 63',
  gla: '250 35 45',
  glb: '250 35',
  glc: '300 43 63',
  gle: '350 400 450 580 43 53 63',
  gls: '450 580 63',
  glk: '250 350',
  gl: '320 350 450 550',
  ml: '320 350 430 500 550 63',
  sl: '450 500 550 600 55 63 65',
  slk: '230 250 280 300 320 350 55',
  slc: '300 43',
  clk: '320 350 430 500 55',
  r: '320 350 500',
  mercedes: '190 240 300 380 450 500 560',
  benz: '190 240 300 380 450 500 560',
  // BMW: the series' numbers (1 to 8 then the engine: 328, 535…), X1–X7, Z3, Z4, Z8, M2–M8
  bmw: '116 118 120 125 128 130 135 140 216 218 220 225 228 230 235 240 316 318 320 323 325 328 330 335 340 418 420 428 430 435 440 ' +
    '518 520 523 525 528 530 535 540 545 550 630 635 640 645 650 730 735 740 745 750 760 840 850',
  x: '1 2 3 4 5 6 7',
  z: '3 4 8',
  m: '2 3 4 5 6 8 35 37 45 56',
  // Volvo: 140 … 960; XC40, 60, 70, 90; V40 … V90
  volvo: '140 240 244 245 260 740 760 780 850 940 960',
  xc: '40 60 70 90',
  v: '40 50 60 70 90',
  // Audi: Q3 … Q8, RS 3 … RS 7
  q: '3 5 7 8 40 45 50 60 70',
  rs: '3 4 5 6 7',
  // Infiniti QX, FX, EX, JX; Genesis GV; Cadillac XT
  qx: '4 30 50 55 56 60 70 80',
  fx: '35 37 45 50',
  ex: '35 37',
  jx: '35',
  gv: '60 70 80',
  xt: '4 5 6',
  // Peugeot, Porsche, Fiat, Saab, Chrysler, Mitsubishi, Nissan's Z, Toyota 86, Tesla Model 3, Hyundai Ioniq 5 / 6 / 9
  peugeot: '104 106 107 108 205 206 207 208 305 306 307 308 404 405 406 407 408 504 505 508 604 605 607 806 807 1007 2008 3008 4007 4008 5008',
  porsche: '356 911 912 914 918 924 928 944 959 968 718',
  fiat: '124 128 500',
  saab: '3 5 9 93 95 99 900 9000',
  chrysler: '200 300',
  mitsubishi: '3000',
  nissan: '240 280 300 350 370',
  toyota: '86',
  model: '3',
  ioniq: '5 6 9',
  // trucks: International, Hino
  international: '4300 4400 4700 4900 7300 7400 7600 8600 9200 9400 9900',
  hino: '155 195 238 258 268 338'
};

/** the models of the makes that are streets of the region (Ford, Cadillac, Lincoln, Mercedes, Mini, Pontiac, Saturn;
    verify5 `denycost.out`): « 2015 Ford Escape » is a car's year, « 1985 lincoln, sonnez fort » is not (ERRATA 26 b). A
    model's code written with a dash or a space counts by its first word (« F-150 » → « f », « C 300 » → « c ») */
export const MAKE_MODELS: Readonly<Record<string, string>> = {
  ford: 'f e transit econoline escape explorer expedition edge ranger focus fusion fiesta mustang taurus flex bronco maverick ecosport ' +
    'windstar freestar crown five excursion aerostar contour escort probe thunderbird mach lightning gt',
  cadillac: 'escalade cts ats xts srx xt4 xt5 xt6 ct4 ct5 ct6 xt ct dts sts deville seville eldorado lyriq elr catera',
  lincoln: 'navigator mkx mkz mkc mkt mks aviator nautilus corsair continental town ls mark zephyr blackwood',
  mercedes: 'a b c e g s cla cls gla glb glc gle gls glk gl ml sl slk slc clk r sprinter metris benz amg eqs eqe eqb eqc',
  mini: 'cooper countryman clubman paceman coupe roadster hardtop',
  pontiac: 'grand sunfire vibe g3 g5 g6 g8 torrent montana aztek firebird trans bonneville wave solstice pursuit sunbird',
  saturn: 'ion vue aura outlook sky astra relay sl sc sw l200 l300'
};

/** the lines of the tire and parts brands that are streets of the region (Michelin, General, Cooper, Dunlop, Wagner,
    Canadian, Royal: verify5 `denycost.out`): « 4 Cooper CS5 », « 2 General Altimax » are counts of that brand (ERRATA 26) */
export const BRAND_LINES: Readonly<Record<string, string>> = {
  michelin: 'x x-ice xice crossclimate defender pilot primacy premier ltx agilis energy latitude alpin',
  general: 'altimax grabber g-max gmax evertrek',
  cooper: 'cs5 discoverer evolution endeavor zeon weather-master weathermaster cobra',
  dunlop: 'graspic winter grandtrek signature sp direzza',
  wagner: 'thermoquiet oex severeduty',
  canadian: 'tire',
  royal: 'purple'
};
