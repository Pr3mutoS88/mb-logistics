import type { Item } from "./db";

const normalizeProductText = (value: string) =>
  value
    .toLocaleLowerCase("de-DE")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Heuristik statt fester Artikelliste: Neue Artikel werden anhand ihres Namens automatisch einer Kategorie zugeordnet.
// Bei unbekannten Bezeichnungen bleibt die neutrale Kategorie erhalten; die Bildlogik verwendet dann ein neutrales Paketmotiv.
/**
 * Regel: [Muster, Kategoriename für neue Lager, bevorzugte Namen bestehender Kategorien].
 * Die bevorzugten Namen werden genutzt, wenn bereits eigene Kategorien gepflegt sind.
 */
type CategoryRule = [RegExp, string, string[]?];

export const inferCategory = (itemName: string, existingCategory = "") => {
  if (existingCategory.trim()) return existingCategory.trim();
  return inferCategoryRule(itemName)?.[1] ?? "Sonstiges";
};

const inferCategoryRule = (itemName: string): CategoryRule | undefined => {
  const n = normalizeProductText(itemName);
  const rules: CategoryRule[] = [
    [
      /\b(wurst|salami|schinken|aufschnitt|leberwurst|bratwurst|wiener|bockwurst|knacker|chorizo|speck|fleischwurst|mortadella|sucuk)\b/,
      "Fleisch & Wurst",
      ["Wurst", "Fleisch & Wurst", "Fleisch"],
    ],
    [
      /\b(rindfleisch|schweinefleisch|hackfleisch|steak|schnitzel|fleisch|hahnchen|huhn|pute|truthahn|geflugel|brustfilet|keule)\b/,
      "Fleisch & Wurst",
      ["Fleisch", "Fleisch & Wurst", "Wurst"],
    ],
    [
      /\b(fisch|lachs|thunfisch|forelle|hering|matjes|garnele|krabben|meeresfruchte|surimi)\b/,
      "Fisch & Meeresfrüchte",
      ["Fisch", "Meeresfrüchte"],
    ],
    [
      /\b(kase|kaese|gouda|emmentaler|camembert|mozzarella|parmesan|frischkase|feta|quark|joghurt|jogurt|skyr|butter|sahne|schmand|creme fraiche|pudding|milchreis)\b/,
      "Milchprodukte",
      ["Käse und Milchprodukte", "Milchprodukte", "Käse"],
    ],
    [
      /\b(milch|haferdrink|mandeldrink|sojadrink|kokosdrink|buttermilch)\b/,
      "Milchprodukte",
      ["Käse und Milchprodukte", "Milchprodukte"],
    ],
    [
      /\b(apfel|birne|banane|orange|mandarine|zitrone|limette|traube|erdbeere|himbeere|heidelbeere|blaubeere|kirsche|pfirsich|nektarine|mango|ananas|kiwi|melone|obst|frucht)\b/,
      "Obst",
    ],
    [
      /\b(mohre|moehre|karotte|kartoffel|zwiebel|knoblauch|tomate|paprika|gurke|zucchini|aubergine|brokkoli|blumenkohl|kohl|salat|rucola|spinat|pilz|champignon|sellerie|lauch|porree|spargel|radieschen|rettich|kurbis|mais|erbse|bohne|linsen|gemuse)\b/,
      "Gemüse",
    ],
    [
      /\b(wasser|mineralwasser|sprudel|saft|nektar|limonade|cola|brause|eistee|energy drink|bier|pils|radler|wein|sekt|kaffeegetrank|getrank)\b/,
      "Getränke",
    ],
    [
      /\b(brot|brotchen|broetchen|toast|baguette|brezel|croissant|kuchen|keksgeback|backware|mehl|hefe|backpulver|tortilla|wrap)\b/,
      "Backwaren & Backzutaten",
    ],
    [
      /\b(nudel|spaghetti|penne|reis|couscous|bulgur|quinoa|haferflocken|muesli|cornflakes|mehl|zucker|salz|pfeffer|gewurz|krauter|gewuerz|essig|olivenol|rapsol|sonnenblumenoel|oel|tomatenmark|passierte tomaten|konserve|dose|bohnen|kichererbsen|linsen|bruehe|suppe|sosse|sauce|ketchup|senf|mayonnaise|pesto|brotaufstrich)\b/,
      "Vorrat & Lebensmittel",
    ],
    [
      /\b(schokolade|schoko|bonbon|gummibarchen|gummibaerchen|chips|snack|riegel|kaugummi|keks|kekse|waffel|praline|suessigkeit|suesswaren|eiscreme)\b/,
      "Süßwaren & Snacks",
      ["Süßigkeiten", "Süßwaren", "Snacks"],
    ],
    [/\b(tiefkuhl|tiefkuehl|pizza|fischstabchen|pommes|tk gemuse|tk obst)\b/, "Tiefkühlkost"],
    [
      /\b(waschmittel|weichspuler|weichspueler|spulmittel|spuelmittel|reiniger|putzmittel|wc reiniger|entkalker|desinfektion|spulmaschinen|spuelmaschinen|waschpulver|muellbeutel|schwamm|putztuch)\b/,
      "Reinigung & Haushalt",
      ["Reinigungsmittel", "Reinigung", "Waschmittel"],
    ],
    [
      /\b(toilettenpapier|klopapier|wc papier|kuchenrolle|kuechenrolle|kuchenpapier|kuechenpapier|taschentuch|papierhandtuch|serviette|frischhaltefolie|alufolie|backpapier|kerze|batterie|beutel|dose|box|haushalt)\b/,
      "Haushalt & Verbrauchsmaterial",
    ],
    [
      /\b(shampoo|duschgel|seife|zahnpasta|zahnburste|zahnbuerste|deo|creme|rasierer|binde|tampon|windel|feuchttuch|hygiene|sonnencreme|handcreme)\b/,
      "Hygiene & Körperpflege",
    ],
    [
      /\b(hundefutter|katzenfutter|tierfutter|vogelfutter|streu|katzenstreu|hundeleine|tierbedarf|leckerlis)\b/,
      "Tierbedarf",
    ],
    [
      /\b(schraube|schrauben|nagel|dubel|dübel|hammer|zange|schraubendreher|bohrer|bohrmaschine|säge|saege|werkzeug|kabelbinder|klebeband|kleber|silicon|silikon|handschuh|schutzbrille)\b/,
      "Werkzeug & Befestigung",
    ],
    [
      /\b(batterie|akku|ladekabel|usb kabel|kabel|stecker|adapter|lampe|leuchtmittel|led|elektronik|netzteil|sicherung)\b/,
      "Elektronik & Elektro",
    ],
    [
      /\b(papier|ordner|hefter|kugelschreiber|stift|bleistift|marker|notizbuch|etikett|druckerpatrone|briefumschlag|buero|büro)\b/,
      "Bürobedarf",
    ],
    [
      /\b(t shirt|shirt|hose|jacke|socke|schuh|stiefel|kleidung|textil|stoff|schuerze|schürze)\b/,
      "Bekleidung & Textilien",
    ],
    [
      /\b(motorol|motoröl|kuehlmittel|kühlmittel|scheibenreiniger|auto|fahrzeug|reifen|wischerblatt)\b/,
      "Fahrzeugbedarf",
    ],
  ];
  return rules.find(([pattern]) => pattern.test(n));
};

const categoryKey = (value: string) => normalizeProductText(value);

/**
 * Kategorie für einen neuen oder geänderten Artikel bestimmen.
 * - Ausdrücklich gewählte Kategorie hat Vorrang.
 * - Ohne eigene Kategorien bleibt das bisherige Verhalten (Kategorie wird automatisch angelegt).
 * - Mit eigenen Kategorien wird nur eine bereits vorhandene Kategorie zugeordnet; sonst bleibt der
 *   Artikel ohne Kategorie, damit keine ungewollten neuen Kategorien entstehen.
 */
/** Auswahlwert für „bewusst ohne Kategorie“. */
export const NO_CATEGORY = "__none__";

export function resolveCategory(itemName: string, chosen: string, existing: readonly string[]): string {
  if (chosen === NO_CATEGORY) return "";
  if (chosen.trim()) return chosen.trim();
  const rule = inferCategoryRule(itemName);
  if (!existing.length) return rule?.[1] ?? "Sonstiges";
  if (!rule) return "";
  const byKey = new Map(existing.map((c) => [categoryKey(c), c]));
  const parts = rule[1].split(/\s*(?:&|\/|,|\bund\b)\s*/).filter(Boolean);
  for (const candidate of [...(rule[2] || []), rule[1], ...parts]) {
    const match = byKey.get(categoryKey(candidate));
    if (match) return match;
  }
  return "";
}

const manualIllustrationKinds = new Set([
  "sausage",
  "meat",
  "fish",
  "apple",
  "eggs",
  "potato",
  "yogurt",
  "butter",
  "cucumber",
  "carrot",
  "tomato",
  "pepper",
  "banana",
  "cheese",
  "lettuce",
  "toiletroll",
  "kitchenroll",
  "fruit",
  "vegetable",
  "milk",
  "beer",
  "juice",
  "water",
  "drink",
  "cereal",
  "coffee",
  "oil",
  "pasta",
  "spice",
  "sweet",
  "pet",
  "tool",
  "hygiene",
  "electronics",
  "box",
  "can",
  "detergent",
  "generic",
]);
export const illustrationKindFor = (item: Item) => {
  // Eine bewusste manuelle Auswahl hat Vorrang. Ohne manuelle Auswahl wird das
  // Motiv deterministisch aus Name, Beschreibung und Kategorie abgeleitet.
  if (item.illustrationKind && manualIllustrationKinds.has(item.illustrationKind))
    return item.illustrationKind;
  const name = normalizeProductText(item.name || "");
  const details = normalizeProductText(`${item.sku || ""} ${item.notes || ""}`);
  const match: Array<[RegExp, string]> = [
    // Produktfamilien mit hoher Spezifität müssen vor allgemeinen Begriffen stehen.
    [/\b(wuerzsauce|wuerz sauce|wurzsauce|wurz sauce|chilisauce)\b/, "sauce"],
    [/\b(tomatenmark|passierte tomaten|dosentomaten|tomaten stuecke|tomaten in dose)\b/, "tomato-can"],
    [/\b(brokolie|brokkoli|broccoli)\b/, "broccoli"],
    [/\b(blumenkohl|karfiol)\b/, "cauliflower"],
    [/\b(spinat)\b/, "spinach"],
    [/\b(erbsen|markerbsen)\b/, "peas"],
    [/\b(mais|maiskolben)\b/, "corn"],
    [/\b(zwiebel|zwiebeln|schalotte|schalotten)\b/, "onion"],
    [/\b(knoblauch|knoblauchzehe|knoblauchzehen)\b/, "garlic"],
    [/\b(deodorant|deo spray|deo roll on|antitranspirant)\b/, "deodorant"],
    [/\b(duschbad|duschgel|schaumbad|koerperwaschgel|koerperpflegebad)\b/, "body-wash"],
    [/\b(zahnbuerste|zahnburste|elektrische zahnbuerste)\b/, "toothbrush"],
    [/\b(zahnpasta)\b/, "toothpaste"],
    [/\b(putzschwamm|spuelschwamm|spuelschwaemme|schwamm|spuellappen|spullappen)\b/, "sponge"],
    [/\b(tampons?|tampon packung)\b/, "tampons"],
    [/\b(brotbeutel|brotbeutel)\b/, "bag"],
    [/\b(tortilla chips?|nachos?|mais chips?)\b/, "tortilla-chips"],
    [/\b(chips?|kartoffelchips?|crisps?)\b/, "chips"],
    [/\b(edamame|sojabohnen?|soja bohnen?)\b/, "edamame"],
    [/\b(kakao|cacao|kakaopulver|trinkschokolade)\b/, "cocoa"],
    [
      /\b(gewuerz|gewurz|gewuerze|gewurze|gewuerzmischung|gewuerzmischungen|paprikapulver|currypulver|zimt|muskat|oregano|basilikum|thymian|rosmarin|kreuzkuemmel|kuemmel|chilipulver|knoblauchpulver|zwiebelpulver|pfeffer|salz|kraeuter|krauter)\b/,
      "spice",
    ],
    [
      /\b(gummibaerchen|gummibarchen|fruchtgummi|lakritz|bonbons?|lutscher|lolly|schokoriegel|riegel|pralinen?|marzipan|kekse?|waffeln?|suessigkeiten|suesswaren|suesse|sussigkeiten)\b/,
      "sweet",
    ],
    [/\b(mayonnaise|mayo)\b/, "mayo"],
    [/\b(mundwasser|mundspuelung|mundspulung|zahnpflege spuelung)\b/, "mouthwash"],
    [/\b(nudeln?|spaghetti|penne|fusilli|farfalle|pasta|lasagneplatten|tortelloni|tortellini)\b/, "pasta"],
    [/\b(reis|basmati|risotto|couscous|bulgur|quinoa)\b/, "rice"],
    [/\b(haferflocken|muesli|granola|cornflakes|cerealien)\b/, "cereal"],
    [/\b(airfryer|heissluftfritteuse|heissluft friteuse)\b/, "airfryer"],
    [/\b(haarspray|haarlack)\b/, "hairspray"],
    [/\b(handwaschseife|handseife|fluessigseife|seifenspender|seife)\b/, "soap"],
    [/\b(kleenex|taschentuecher|taschentuch|papiertaschentuecher|kosmetiktuecher)\b/, "tissues"],
    [/\b(klostein|wc stein|toilettenstein|wc reiniger tabs)\b/, "toilet-cleaner"],
    [/\b(klopapier|toilettenpapier|wc papier|toilettenrolle)\b/, "toiletroll"],
    [/\b(kuechenpapier|kuechenrolle|haushaltstuch|papierhandtuch)\b/, "kitchenroll"],
    [/\b(bambussprossen|bambus sprossen)\b/, "bamboo-shoots"],
    [/\b(champignon|champignons|pilze|pilz)\b/, "mushroom"],
    [/\b(duftkerze|teelicht|stumpenkerze|kerzen?)\b/, "candle"],
    [/\b(apfelmus|apfelmuss|mus|konfiture|marmelade|fruchtaufstrich|kompott)\b/, "jar"],
    [
      /\b(mayonnaise|mayo|ketchup|senf|remoulade|bbq sauce|grillsosse|grillsauce|salatdressing|wuerzsauce|wurzsauce|chilisauce)\b/,
      "sauce",
    ],
    [/\b(milch|haferdrink|mandeldrink|sojadrink|buttermilch)\b/, "milk"],
    [/\b(joghurt|jogurt|quark|skyr|pudding)\b/, "yogurt"],
    [/\b(butter|margarine)\b/, "butter"],
    [/\b(kaese|gouda|emmentaler|camembert|mozzarella|parmesan|feta)\b/, "cheese"],
    [
      /\b(wurst|salami|bratwurst|wiener|bockwurst|knacker|chorizo|fleischwurst|mortadella|leberwurst|sucuk|aufschnitt|schinken)\b/,
      "sausage",
    ],
    [
      /\b(rindfleisch|schweinefleisch|hackfleisch|steak|schnitzel|fleisch|haehnchen|huhn|pute|truthahn|gefluegel)\b/,
      "meat",
    ],
    [/\b(fisch|lachs|thunfisch|forelle|hering|matjes|garnele|krabben|meeresfruechte)\b/, "fish"],
    [/\b(apfel|aepfel|birne|birnen)\b/, "apple"],
    [/\b(eier?|eierkarton)\b/, "eggs"],
    [/\b(kartoffel|kartoffeln)\b/, "potato"],
    [/\b(gurke|cornichon|gewuerzgurke)\b/, "cucumber"],
    [/\b(rote beete|rote ruebe|rote rueben|randen|rote bete)\b/, "beetroot"],
    [/\b(rotkraut|rotkohl|blaukraut|sauerkraut|weisskohl|weisskraut|spitzkohl|chinakohl)\b/, "cabbage"],
    [/\b(gefluegelfond|huehnerfond|rinderfond|gemuesefond|bruehe|bouillon|fond)\b/, "soup"],
    [/\b(moehre|karotte)\b/, "carrot"],
    [/\b(tomate|tomaten)\b/, "tomato"],
    [/\b(paprika)\b/, "pepper"],
    [/\b(banane|bananen)\b/, "banana"],
    [/\b(salat|kopfsalat|eisbergsalat|rucola|feldsalat)\b/, "lettuce"],
    [/\b(bohnen|bohne|kichererbsen|linsen|konserve|konservendose)\b/, "can"],
    [/\b(apfelsaft|orangensaft|saft|nektar)\b/, "juice"],
    [/\b(mineralwasser|wasser|sprudel)\b/, "water"],
    [/\b(bier|pils|radler|weizenbier)\b/, "beer"],
    [/\b(wein|sekt|limonade|cola|eistee|getraenk)\b/, "drink"],
    [/\b(brot|broetchen|toast|baguette|brezel)\b/, "bread"],
    [/\b(oel|olivenoel|rapsoel|sonnenblumenoel|essig)\b/, "oil"],
    [/\b(gewuerz|pfeffer|salz|kraeuter|zimt|curry)\b/, "spice"],
    [/\b(kaffee|tee)\b/, "coffee"],
    [
      /\b(schokolade|schoko|bonbon|bonbons|praline|pralinen|gummibaerchen|gummibarchen|fruchtgummi|lakritz|lutscher|lolly|schokoriegel|riegel|marzipan|suessigkeit|suessigkeiten|suesswaren|keks|kekse|waffel|waffeln)\b/,
      "sweet",
    ],
    [/\b(waschmittel|weichspueler|spuelmittel|reiniger|putzmittel|waschpulver)\b/, "detergent"],
    [/\b(zahnpasta|shampoo|duschgel|deo|rasierer|windel|feuchttuch|mundwasser)\b/, "hygiene"],
    [/\b(hundefutter|katzenfutter|tierfutter|katzenstreu)\b/, "pet"],
    [/\b(schraube|nagel|hammer|zange|schraubendreher|bohrer|werkzeug)\b/, "tool"],
    [/\b(batterie|akku|ladekabel|usb kabel|lampe|leuchtmittel|elektronik)\b/, "electronics"],
  ];
  for (const [pattern, kind] of match) if (pattern.test(name)) return kind;
  // SKU/Beschreibung werden nur genutzt, wenn der Name selbst keine sichere Zuordnung liefert.
  for (const [pattern, kind] of match) if (pattern.test(details)) return kind;
  const category = normalizeProductText(item.category || "");
  const material = normalizeProductText(item.material || "");
  // Vollständige Kategorie-Fallbacks für den bestehenden Katalog. Diese greifen erst,
  // wenn Produktname sowie SKU/Beschreibung kein spezifisches Motiv ergeben.
  const categoryRules: Array<[RegExp, string]> = [
    [/nudel|pasta/, "pasta"],
    [/gewurz|krauter|wuerz|wurz/, "spice"],
    [/sussigkeit|suessigkeit|susswaren|suesswaren|snack/, "sweet"],
    [/kakao/, "cocoa"],
    [/reis/, "rice"],
    [/cerealien|getreidefruhstuck/, "cereal"],
    [/kaffee|tee/, "coffee"],
    [/konfiture|marmelade|brotaufstrich/, "jar"],
    [/essig|ol/, "oil"],
    [/wurzsauce|sauce|sosse/, "sauce"],
    [/bier/, "beer"],
    [/getrank/, "drink"],
    [/obst|frucht/, "fruit"],
    [/gemuse|kohl|pilze|pilz|graser/, "vegetable"],
    [/butter|margarine/, "butter"],
    [/milchprodukt/, "milk"],
    [/kase/, "cheese"],
    [/fleisch/, "meat"],
    [/wurst/, "sausage"],
    [/fisch/, "fish"],
    [/bohnen/, "can"],
    [/kartoffel/, "potato"],
    [/backwaren|brot/, "bread"],
    [/hygiene/, "hygiene"],
    [/reinigungsmittel|waschmittel/, "detergent"],
    [/batterien/, "electronics"],
    [/kerzen/, "candle"],
    [/kamin|ofen/, "tool"],
    [/fertiggerichte|suppe/, "can"],
  ];
  for (const [pattern, kind] of categoryRules) if (pattern.test(category)) return kind;
  if (/tetrapack/.test(material)) return "milk";
  if (/glasflasche/.test(material)) return "drink";
  if (/waschmittel|kunststoffkanister/.test(material)) return "detergent";
  // Nie mehr irreführender Karton als universelles Ersatzmotiv.
  return "generic";
};
