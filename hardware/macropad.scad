// Macropad „Signet“ – Gehäuse zweiteilig
//   Ring (Rahmen, kopfüber gedruckt) + Wanne (Boden + Wände bis unter die Platte),
//   Platte liegt auf der Wanne, Lippe im Ring drückt sie von oben fest (Ring rastet an der Wanne),
//   4-mm-Switch-Platte mit Stegen, LED-Statusleiste vorne mit Diffusor,
//   S3-Board mit USB-C in der Rückwand + Niederhalter
// Koordinaten: X = Breite, Y = Tiefe (vorne = 0), Z = Höhe

teil = "alle";       // Anzeige/Export: "alle", "ring", "wanne", "platte", "niederhalter" oder "diffusor"

breite       = 72;   // mm, Außenmaß Rahmen (72 statt 69, damit LED-Platine unten passt)
tiefe        = 88;   // mm, Außenmaß Rahmen
hoehe_vorne  = 23.5; // mm, Gesamthöhe vorne ohne Keycaps (an K2 Pro per Testdruck abgeglichen)
neigung_k2   = (33.2 - 24.85) / 121.6;           // Steigung K2 Pro laut Datenblatt (~3,9°)
hoehe_hinten = hoehe_vorne + tiefe * neigung_k2; // ergibt ~29,5 mm

rahmen_hoehe = 18.8; // mm, Alurahmen K2 Pro (18 gemessen, per Testdruck +0,8)
wand         = 5;    // mm, Wandstärke Rahmen (wie Alu K2 Pro)
spiel        = 0.2;  // mm, Luft zwischen Ring und Wanne bzw. Ring und Platte
ueberstand   = wand + spiel; // so weit springt die Wanne gegenüber dem Ring zurück (5,2 mm)

unter_wand   = 2;    // mm, Wandstärke Wanne vorne/hinten
unter_wand_s = 1.6;  // mm, Wandstärke Wanne seitlich (innen 58,4 mm breit, Platz für LED-Platine)
boden        = 1.5;  // mm, Bodenstärke

platte_tiefe = 7.95; // mm, Oberkante Rahmen bis Oberkante Platte (gemessen K2 Pro)
platte_dicke = 4;    // mm, Gesamtdicke Platte (Stege zwischen den Switches)
clip_dicke   = 1.5;  // mm, oberste Schicht mit 14er-Ausschnitten – hier rasten die Switch-Clips ein
freistellung = 15;   // mm, Tasche unter der Clip-Schicht, damit die Clips Platz haben

// Lippe: umlaufend innen im Ring, liegt auf dem Plattenrand und drückt die Platte auf die Wanne.
// Damit legt die Platte die Höhe des Rings fest.
lippe        = 1.2;  // mm, so weit ragt die Lippe aus der Ringwand (1,0 mm über der Platte)
lippe_d      = 1;    // mm, Dicke des senkrechten Teils, darüber 45°-Schräge zur Wand

// LED-Platine WS2812B-8: steht hochkant hinter der Front, LEDs nach vorne, LED-Reihe oben
led_l        = 57.5; // mm, Länge Platine
led_h        = 10.5; // mm, Höhe Platine
led_d        = 2.7;  // mm, Dicke inkl. LEDs
led_von_oben = 3;    // mm, LED-Mitte unter Platinen-Oberkante
led_mulde    = 0.5;  // mm, so tief sitzt die Platine im Boden (Luft zur Platte)
led_spiel    = 0.3;  // mm, Luft um die Platine
schlitz_b    = 54;   // mm, Breite Lichtschlitz in der Rahmenfront
schlitz_h    = 3;    // mm, Höhe Lichtschlitz
sperre_b     = 1.4;  // mm, Breite der Sperrblöcke ab Seitenwand (greift ~0,75 mm hinter das Platinenende)
sperre_t     = 2;    // mm, Tiefe der Sperrblöcke (Y)
sperre_h     = 2.7;  // mm, Höhe ab Platinen-Oberkante nach unten: deckt nur das obere GND-Pad,
                     //     VCC, IN und unteres GND bleiben frei

// Diffusor (eigenes Teil, transparent drucken): sitzt nur im Ring. Zunge füllt den Ringschlitz,
// Flansch liegt innen in einer Tasche des Rings und wird von der Wannenwand gehalten.
// Die Wannenwand hat nur einen offenen Lichtschlitz.
diff_spiel   = 0.15; // mm, Luft rundum zwischen Diffusor und Gehäuse
diff_flansch = 1.5;  // mm, so weit steht der Flansch links/rechts über den Schlitz
diff_zurueck = 0.3;  // mm, Zunge sitzt so weit hinter der Frontfläche
diff_flansch_d = 1;  // mm, Dicke des Flansches = Tiefe der Tasche innen in der Ringfront

// Rastnasen: an den Wannen-Seitenwänden außen, greifen in eine Nut innen im Ring
rast_ueber   = 0.8;  // mm, so weit ragt die Nase aus der Wanne (0,6 mm Überdeckung zum Ring)
rast_h       = 3;    // mm, Höhe der Nase: oben flache Einführschräge, unten 45° (hält, druckt ohne Support)
rast_laenge  = 8;    // mm, Länge entlang der Wand
rast_ab      = 3.5;  // mm, Mitte der Nase über der Ring-Unterkante
rast_nut     = 1;    // mm, Tiefe der Nut im Ring
rast_spiel   = 0;    // mm, Luft zwischen Nase und Nut-Unterkante (0 = Ring sitzt spielfrei)
rast_y       = [14, 74]; // mm, Positionen an linker und rechter Seite, nah an den Ecken (Wand dort steif)

// ESP32-S3 SuperMini: liegt flach auf dem Boden, USB-C zeigt nach hinten durch die Rückwand
s3_l         = 23.5; // mm, Länge Platine ohne Buchse
s3_b         = 18;   // mm, Breite Platine
s3_usb_ueber = 1.5;  // mm, so weit steht die USB-Buchse über die Platine (25,0 - 23,5)
s3_h         = 5;    // mm, Gesamthöhe mit Buchse
s3_usb_mitte = 2.9;  // mm, Mitte USB-Buchse über Platinen-Unterseite (gemessen: knapp unter 3)
s3_spiel     = 0.1;  // mm, Luft um die Platine (seitlich an den Führungen)
usb_zurueck  = 0.5;  // mm, Buchse endet so weit hinter der Außenfläche der Rückwand
fuehrung_h   = 1.5;  // mm, Höhe der seitlichen Führungen

// Niederhalter (eigenes Teil): Steg quer über das S3-Board,
// klemmt in Kerben zweier Pfosten und drückt von oben auf die USB-Buchse
steg_b       = 3;    // mm, Breite des Stegs (Y) = Breite der Kerben (ohne Spiel -> klemmt)
steg_d       = 2;    // mm, Dicke des Stegs (Z)
pfosten_b    = 2;    // mm, Breite der Pfosten neben dem Board (X)
steg_abstand = 4;    // mm, Mitte Steg vor der Innenseite der Rückwand (liegt über der Buchse)

usb_x        = 44;   // mm, Mitte USB-C (= Mitte S3-Board), rechts vom EC11
usb_b        = 9.3;  // mm, Breite Öffnung = Buchsengehäuse 8,94 mm + Luft (Buchse sitzt in der Wand)
usb_h        = 3.6;  // mm, Höhe Öffnung = Buchsengehäuse 3,26 mm + Luft

raster       = 19.05; // mm, Tastenabstand (MX-Standard)
switch_loch  = 14;    // mm, Ausschnitt für MX-Switch
ec11_loch    = 7.2;   // mm, Bohrung für EC11-Gewindehülse (M7)

// Rundungen
r_ecke       = 3;    // mm, senkrechte Außenecken Rahmen
r_kante      = 1.5;  // mm, untere Außenkante Ring (gerundet)
fase         = 1;    // mm, obere Außenkante Ring (45°-Fase, liegt beim Druck auf dem Bett)
r_innen      = 1;    // mm, Ecken der Rahmenöffnung (Platte folgt mit r_innen - spiel)
r_unten      = 2;    // mm, senkrechte Außenecken Wanne
r_usb        = 1.6;  // mm, Ecken der USB-Öffnung (fast halbrund wie die Buchse)
kanten_schritte = 4; // Anzahl Stufen für die gerundete Oberkante

$fa = 4;
$fs = 0.3;

winkel = atan((hoehe_hinten - hoehe_vorne) / tiefe);

// Höhe der Oberkante an Position y
function z_oben(y) = hoehe_vorne + (hoehe_hinten - hoehe_vorne) * y / tiefe;
// Unterkante Rahmen an Position y
function z_rahmen_unten(y) = z_oben(y) - rahmen_hoehe;
// Unterkante Platte an Position y
function z_platte_unten(y) = z_oben(y) - platte_tiefe - platte_dicke;

// Seitenprofil (Y/Z) über die Breite b extrudieren, ab x0
module profil(x0, b, punkte) {
    translate([x0, 0, 0])
        rotate([90, 0, 90])
            linear_extrude(b)
                polygon(punkte);
}

// Schräger Block zwischen zwei Höhenfunktionen-Werten, Rechteck x0..x0+b, y0..y1
module block(x0, b, y0, y1, zu0, zu1, zo0, zo1) {
    profil(x0, b, [[y0, zu0], [y1, zu1], [y1, zo1], [y0, zo0]]);
}

// Lineare Höhe zwischen Wert a (bei y = 0) und b (bei y = tiefe)
function lin(a, b, y) = a + (b - a) * y / tiefe;

// Schräge Schicht über die ganze Fläche: Unter-/Oberkante jeweils bei y = 0 und y = tiefe
module keil(zu0, zu1, zo0, zo1) {
    profil(-1, breite + 2, [
        [-1,        lin(zu0, zu1, -1)],
        [tiefe + 1, lin(zu0, zu1, tiefe + 1)],
        [tiefe + 1, lin(zo0, zo1, tiefe + 1)],
        [-1,        lin(zo0, zo1, -1)]
    ]);
}

// Abgerundetes Rechteck (2D), r = 0 ergibt scharfe Ecken
module rrechteck(w, d, r) {
    if (r > 0) offset(r = r) offset(delta = -r) square([w, d]);
    else square([w, d]);
}

// Senkrechter Block mit gerundeten Ecken, oben/unten schräg begrenzt (Werte bei y = 0 / tiefe)
module rblock(x0, y0, w, d, r, zu0, zu1, zo0, zo1) {
    intersection() {
        translate([x0, y0, -5]) linear_extrude(60) rrechteck(w, d, r);
        keil(zu0, zu1, zo0, zo1);
    }
}

// Ring-Außenform: gerundete Ecken, unten gerundete Kante, oben Fase
module rahmen_aussen() {
    zu0 = z_rahmen_unten(0); zu1 = z_rahmen_unten(tiefe);
    zo0 = z_oben(0);         zo1 = z_oben(tiefe);
    // Hauptkörper zwischen unterer und oberer Rundung
    rblock(0, 0, breite, tiefe, r_ecke,
           zu0 + r_kante, zu1 + r_kante, zo0 - fase, zo1 - fase);
    // Viertelkreis an der Unterkante (gespiegelt zur Oberkante)
    for (i = [0 : kanten_schritte - 1]) {
        hull() {
            for (t = [i, i + 1] * 90 / kanten_schritte) {
                e = r_kante * (1 - cos(t));           // Einzug
                h = r_kante - r_kante * sin(t);       // Höhe über der Rahmenunterkante
                rblock(e, e, breite - 2 * e, tiefe - 2 * e, max(r_ecke - e, 0.01),
                       zu0 + h, zu1 + h, zu0 + h + 0.01, zu1 + h + 0.01);
            }
        }
    }
    // Fase an der Oberkante: Hülle aus voller Kontur unten und eingezogener Kontur oben
    hull() {
        rblock(0, 0, breite, tiefe, r_ecke,
               zo0 - fase - 0.01, zo1 - fase - 0.01, zo0 - fase, zo1 - fase);
        rblock(fase, fase, breite - 2 * fase, tiefe - 2 * fase, r_ecke - fase,
               zo0 - 0.01, zo1 - 0.01, zo0, zo1);
    }
}

// LED-Platine: Vorderkante (= Innenseite vordere Wannenwand) und Höhe der LED-Mitte
led_y0 = ueberstand + unter_wand;
led_z  = boden - led_mulde + led_h - led_von_oben;

// S3-Board: Buchse schließt mit der Innenseite der Rückwand ab
s3_y1  = tiefe - ueberstand - usb_zurueck;  // Vorderkante USB-Buchse, steckt in der Rückwand
s3_y0  = s3_y1 - s3_usb_ueber - s3_l;       // vordere Platinenkante
// (hintere Platinenkante = s3_y1 - s3_usb_ueber liegt an der Innenseite der Rückwand an)
usb_z  = boden + s3_usb_mitte;              // Mitte USB-Öffnung über Tisch

// Niederhalter: Lage
steg_y0 = s3_y1 - steg_abstand - steg_b / 2; // Vorderkante Steg
steg_z0 = boden + s3_h;                      // Unterkante Steg = Oberkante USB-Buchse
steg_x0 = usb_x - s3_b / 2 - s3_spiel - pfosten_b;  // linke Außenkante Pfosten/Steg
steg_l  = s3_b + 2 * s3_spiel + 2 * pfosten_b;      // Länge Steg = über beide Pfosten

// Stadion-Form (Langloch) in der X-Z-Ebene, von y0 nach hinten, Länge l
module langloch(b, h, y0, l) {
    hull()
        for (x = [(breite - b + h) / 2, (breite + b - h) / 2])
            translate([x, y0, led_z])
                rotate([-90, 0, 0])
                    cylinder(d = h, h = l);
}

// Diffusor-Flansch: sitzt innen in der Ringfront, wird von der Wannenwand gehalten
diff_flansch_b = schlitz_b + 2 * diff_flansch;

// ---------- Ring (eigenes Druckteil, kopfüber: Oberseite flach aufs Bett, Support am Lichtschlitz) ----------

module ring() {
    zr0 = z_rahmen_unten(0); zr1 = z_rahmen_unten(tiefe);
    zo0 = z_oben(0);         zo1 = z_oben(tiefe);
    zl0 = zo0 - platte_tiefe; zl1 = zo1 - platte_tiefe;   // Plattenoberseite = Unterkante Lippe
    w2  = wand + lippe;
    difference() {
        rahmen_aussen();
        // Öffnung unterhalb der Lippe (Wandstärke "wand"): hier stecken Wanne und Platte
        rblock(wand, wand, breite - 2 * wand, tiefe - 2 * wand, r_innen,
               zr0 - 1, zr1 - 1, zl0, zl1);
        // Öffnung innerhalb der Lippe, über die ganze Höhe
        rblock(w2, w2, breite - 2 * w2, tiefe - 2 * w2, r_innen,
               zr0 - 1, zr1 - 1, zo0 + 1, zo1 + 1);
        // 45°-Schräge über der Lippe (druckt kopfüber ohne Support)
        hull() {
            rblock(w2, w2, breite - 2 * w2, tiefe - 2 * w2, r_innen,
                   zl0 + lippe_d, zl1 + lippe_d, zl0 + lippe_d + 0.01, zl1 + lippe_d + 0.01);
            rblock(wand, wand, breite - 2 * wand, tiefe - 2 * wand, r_innen,
                   zl0 + lippe_d + lippe - 0.01, zl1 + lippe_d + lippe - 0.01,
                   zl0 + lippe_d + lippe, zl1 + lippe_d + lippe);
        }
        // Öffnung oberhalb der Schräge (Wandstärke "wand")
        rblock(wand, wand, breite - 2 * wand, tiefe - 2 * wand, r_innen,
               zl0 + lippe_d + lippe - 0.01, zl1 + lippe_d + lippe - 0.01, zo0 + 1, zo1 + 1);
        // Lichtschlitz durch die Ringfront
        langloch(schlitz_b, schlitz_h, -1, wand + 1.01);
        // Tasche für den Diffusor-Flansch (innen in der Ringfront)
        langloch(diff_flansch_b + 2 * diff_spiel, schlitz_h + 2 * diff_spiel,
                 wand - diff_flansch_d - diff_spiel, diff_flansch_d + diff_spiel + 0.01);
        // Nuten für die Rastnasen der Wanne. Unterkante liegt genau an der 45°-Unterseite
        // der Nase (Ring kann nicht hochrutschen), oben 0,5 mm Luft über der Nase.
        for (y = rast_y, s = [0, 1]) {
            zc  = z_rahmen_unten(y) + rast_ab;
            zu  = zc - rast_h / 2 + spiel - rast_spiel;        // Nase an der Ring-Innenseite
            zt  = zc - rast_h / 2 + rast_ueber;                // Nasenspitze
            zo  = zt + (rast_ueber - spiel) * (rast_h - rast_ueber) / (rast_ueber + 0.5) + 0.5;
            translate([s == 0 ? wand - rast_nut : breite - wand - 0.01,
                       y - rast_laenge / 2 - 0.5, zu])
                cube([rast_nut + 0.01, rast_laenge + 1, zo - zu]);
        }
    }
}

// ---------- Wanne (eigenes Druckteil, Boden unten, Support an Lichtschlitz und USB-Öffnung) ----------

module wanne() {
    a  = ueberstand;
    zp0 = z_platte_unten(0); zp1 = z_platte_unten(tiefe);
    difference() {
        // Außenform: zurückgesetzt, reicht bis zur Plattenunterkante (Platte liegt auf der Wand)
        rblock(a, a, breite - 2 * a, tiefe - 2 * a, r_unten, 0, 0, zp0, zp1);
        // Innenraum (scharfe Ecken, damit die LED-Platine vorne Platz hat)
        ix = a + unter_wand_s;
        iy = a + unter_wand;
        rblock(ix, iy, breite - 2 * ix, tiefe - 2 * iy, 0,
               boden, boden, zp0 + 1, zp1 + 1);
        // USB-C-Öffnung in der Rückwand, Ecken gerundet
        translate([usb_x - usb_b / 2, tiefe - a + 1, usb_z - usb_h / 2])
            rotate([90, 0, 0])
                linear_extrude(unter_wand + 2)
                    rrechteck(usb_b, usb_h, r_usb);
        // Mulde im Boden für die LED-Platine (direkt hinter der vorderen Wand)
        translate([(breite - led_l) / 2 - led_spiel, led_y0, boden - led_mulde])
            cube([led_l + 2 * led_spiel, led_d + led_spiel, led_mulde + 0.01]);
        // Lichtschlitz durch die vordere Wannenwand (offen, Diffusor sitzt im Ring)
        langloch(schlitz_b, schlitz_h, a - 0.01, unter_wand + 0.02);
    }
    // Niedrige Rippe hinter der LED-Platine, hält sie an der Frontwand
    // (links frei für die Lötpads/Kabel)
    translate([breite / 2 - 20, led_y0 + led_d + led_spiel, boden - 0.01])
        cube([40, 1.2, 3]);
    // Sperrblöcke an beiden Platinenenden oben: verhindern, dass die Platine nach hinten kippt.
    // Hängen an der Seitenwand; 1,2 mm Überhang druckt ohne Support.
    for (s = [0, 1])
        sperrblock(s == 0 ? a + unter_wand_s : breite - a - unter_wand_s,
                   s == 0 ? 1 : -1);
    // S3-Board: zwei seitliche Führungen + Anschlag vorne.
    // Beim Einstecken drückt der Stecker das Board gegen den Anschlag,
    // beim Abziehen hält die Rückwand die Buchse.
    for (s = [-1, 1])
        translate([usb_x + s * (s3_b / 2 + s3_spiel) + (s < 0 ? -1.2 : 0),
                   s3_y0 + 2, boden - 0.01])
            cube([1.2, s3_l - 4, fuehrung_h]);
    translate([usb_x - s3_b / 2, s3_y0 - s3_spiel - 1.5, boden - 0.01])
        cube([s3_b, 1.5, fuehrung_h + 0.5]);
    // Zwei Pfosten neben dem Board mit Kerbe für den Niederhalter
    for (x0 = [steg_x0, steg_x0 + steg_l - pfosten_b])
        difference() {
            translate([x0, steg_y0 - 1.5, boden - 0.01])
                cube([pfosten_b, steg_b + 3, steg_z0 + steg_d - boden]);
            translate([x0 - 1, steg_y0, steg_z0])
                cube([pfosten_b + 2, steg_b, steg_d + 1]);
        }
    // Rastnasen außen an den Seitenwänden (greifen in die Nuten im Ring)
    for (y = rast_y) {
        rastnase(a, -1, y);
        rastnase(breite - a, 1, y);
    }
}

// Rastnase an der Wanne-Außenwand x = xw, ragt in Richtung dir nach außen.
// Oben lange flache Schräge (Ring gleitet beim Aufschieben drüber), unten 45° (hält den Ring,
// lässt sich mit Kraft wieder abziehen).
module rastnase(xw, dir, yc) {
    zc = z_rahmen_unten(yc) + rast_ab;
    zt = zc - rast_h / 2 + rast_ueber;             // Höhe der Nasenspitze
    translate([xw, yc - rast_laenge / 2, 0])
        rotate([90, 0, 0]) mirror([0, 0, 1])       // Profil in X-Z, Extrusion nach +Y
            linear_extrude(rast_laenge)
                polygon([[-dir * 0.5, zc - rast_h / 2 - 0.5], [dir * rast_ueber, zt],
                         [-dir * 0.5, zc + rast_h / 2]]);
}

// Sperrblock an der Seitenwand x = xw, ragt in Richtung dir hinter das Platinenende
module sperrblock(xw, dir) {
    y0  = led_y0 + led_d + led_spiel;              // direkt hinter der Platine
    z1  = boden - led_mulde + led_h;               // Platinen-Oberkante
    z0  = z1 - sperre_h;                           // Unterkante des Blocks
    translate([xw, y0, 0])
        rotate([90, 0, 0]) mirror([0, 0, 1])       // Profil in X-Z, Extrusion nach +Y
            linear_extrude(sperre_t)
                polygon([[-dir * 0.5, z0], [dir * sperre_b, z0],
                         [dir * sperre_b, z1], [-dir * 0.5, z1]]);
}

// ---------- Switch-Platte (eigenes Druckteil, flach drucken) ----------

// Mittelpunkt einer Taste: Spalte c (0 = links), Reihe r (0 = vorne)
// Das Raster läuft entlang der schrägen Platte, daher cos(winkel) in Y
function pos(c, r) = [
    wand + (breite - 2 * wand - 3 * raster) / 2 + raster * (c + 0.5),
    wand + (tiefe - 2 * wand - 4 * raster * cos(winkel)) / 2
         + raster * cos(winkel) * (r + 0.5)
];

// Kind-Objekt auf die Plattenoberseite an Position (c, r) setzen, mitgeneigt
module auf_platte(c, r) {
    p = pos(c, r);
    translate([p[0], p[1], z_oben(p[1]) - platte_tiefe])
        rotate([winkel, 0, 0])
            children();
}

// Tasche unter der Clip-Schicht (lokale Koordinaten: z = 0 ist Plattenoberseite)
module freistellung_tasche() {
    translate([-freistellung / 2, -freistellung / 2, -clip_dicke - 10])
        cube([freistellung, freistellung, 10]);
}

// Layout: hinten links EC11, sonst 11 Switches
module ausschnitte() {
    for (r = [0:3], c = [0:2])
        auf_platte(c, r) {
            if (r == 3 && c == 0)
                cylinder(d = ec11_loch, h = 10, center = true, $fn = 48);
            else
                cube([switch_loch, switch_loch, 10], center = true);
            freistellung_tasche();
        }
}

module platte() {
    k = wand + spiel;
    difference() {
        rblock(k, k, breite - 2 * k, tiefe - 2 * k, max(r_innen - spiel, 0),
               z_platte_unten(0), z_platte_unten(tiefe),
               z_oben(0) - platte_tiefe, z_oben(tiefe) - platte_tiefe);
        ausschnitte();
    }
}

// ---------- Niederhalter (eigenes Druckteil, flach drucken) ----------

module niederhalter() {
    translate([steg_x0, steg_y0, steg_z0])
        cube([steg_l, steg_b, steg_d]);
}

// ---------- Diffusor (eigenes Druckteil, transparent) ----------

module diffusor() {
    // Zunge: füllt den Schlitz, vorne leicht zurückgesetzt
    langloch(schlitz_b - 2 * diff_spiel, schlitz_h - 2 * diff_spiel,
             diff_zurueck, wand - diff_flansch_d - diff_zurueck + 0.01);
    // Flansch: breiter als der Schlitz, liegt bündig in der Tasche der Ringfront
    langloch(diff_flansch_b, schlitz_h, wand - diff_flansch_d, diff_flansch_d);
}

if (teil == "alle" || teil == "ring")         color("#222") ring();
if (teil == "alle" || teil == "wanne")        color("#333") wanne();
if (teil == "alle" || teil == "platte")       color("#888") platte();
if (teil == "alle" || teil == "niederhalter") color("#c63") niederhalter();
if (teil == "alle" || teil == "diffusor")     color("white", 0.7) diffusor();

// Platzhalter (nur Anzeige, werden nicht exportiert)
%translate([(breite - led_l) / 2, led_y0, boden - led_mulde])
    cube([led_l, led_d, led_h]);                                  // LED-Platine
%translate([usb_x - s3_b / 2, s3_y0, boden])
    cube([s3_b, s3_l, 1.2]);                                      // S3-Platine
%translate([usb_x - 4.5, s3_y1 - s3_usb_ueber - 7, usb_z - 1.6])
    cube([9, 7 + s3_usb_ueber, 3.2]);                             // USB-C-Buchse
