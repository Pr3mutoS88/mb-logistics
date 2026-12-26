import type { Item } from "../db";
import { illustrationKindFor } from "../catalog";

export function ItemIllustration({ item }: { item: Item }) {
  const kind = illustrationKindFor(item);
  const label: Record<string, string> = {
    "tortilla-chips": "TORTILLA-CHIPS",
    chips: "CHIPS",
    edamame: "EDAMAME",
    cocoa: "KAKAO",
    airfryer: "AIRFRYER",
    sausage: "WURST",
    meat: "FLEISCH",
    fish: "FISCH",
    apple: "APFEL",
    eggs: "EIER",
    potato: "KARTOFFEL",
    yogurt: "JOGHURT",
    butter: "BUTTER",
    milk: "MILCH",
    detergent: "WASCH",
    drink: "GETRÄNK",
    fruit: "OBST",
    vegetable: "GEMÜSE",
    bread: "BROT",
    can: "KONSERVE",
    pasta: "NUDELN",
    oil: "ÖL",
    spice: "GEWÜRZ",
    coffee: "KAFFEE",
    sweet: "SÜSS",
    pet: "TIER",
    tool: "WERKZEUG",
    hygiene: "HYGIENE",
    toiletroll: "WC-PAPIER",
    kitchenroll: "KÜCHENROLLE",
    cheese: "KÄSE",
    lettuce: "SALAT",
    electronics: "TECHNIK",
    box: "HAUSHALT",
    generic: "ARTIKEL",
    produce: "OBST & GEMÜSE",
    cucumber: "GURKE",
    carrot: "MÖHRE",
    tomato: "TOMATE",
    pepper: "PAPRIKA",
    banana: "BANANE",
    juice: "SAFT",
    water: "WASSER",
    beer: "BIER",
    cereal: "MÜSLI",
    jar: "FRUCHTGLAS",
    hairspray: "HAARSPRAY",
    soap: "SEIFE",
    tissues: "TASCHENTÜCHER",
    "toilet-cleaner": "WC-REINIGER",
    "bamboo-shoots": "SPROSSEN",
    mushroom: "CHAMPIGNONS",
    candle: "DUFTKERZE",
  };
  return (
    <svg
      className={`product-illustration illustration-${kind}`}
      viewBox="0 0 64 64"
      role="img"
      aria-label={`${item.name} – Illustration`}
    >
      <ellipse cx="33" cy="56" rx="22" ry="4" fill="#183b2b" opacity=".13" />
      {kind === "sausage" && (
        <g>
          <path
            d="M14 39 Q10 31 17 25 L39 15 Q48 12 51 20 Q54 27 46 32 L25 45 Q17 49 14 39Z"
            fill="#b85e50"
            stroke="#8d3f38"
            strokeWidth="1.5"
          />
          <path
            d="M15 29 L10 25 M16 39 L11 43 M47 18 L53 14 M48 29 L55 32"
            stroke="#8d3f38"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path d="M21 30 L40 21 M25 38 L44 29" stroke="#dc9380" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
      {kind === "meat" && (
        <g>
          <path
            d="M14 31 Q17 18 31 20 Q39 13 47 22 Q56 31 47 43 Q38 53 25 47 Q13 43 14 31Z"
            fill="#bd6257"
            stroke="#8f3d37"
            strokeWidth="1.5"
          />
          <path d="M24 27 Q33 22 40 29 Q44 34 38 40 Q29 45 23 38 Q19 33 24 27Z" fill="#efb4a6" />
          <path d="M28 29 Q34 26 38 31 Q40 35 35 38 Q29 39 27 35Z" fill="#fff0df" />
        </g>
      )}
      {kind === "fish" && (
        <g>
          <path
            d="M10 32 Q24 14 43 27 L53 20 L51 32 L53 44 L43 37 Q24 50 10 32Z"
            fill="#83b8c2"
            stroke="#3c7c88"
            strokeWidth="1.5"
          />
          <circle cx="21" cy="30" r="2" fill="#183e45" />
          <path d="M29 24 Q34 32 29 40 M35 26 Q40 32 35 38" stroke="#d6edf0" strokeWidth="1.5" fill="none" />
        </g>
      )}
      {kind === "apple" && (
        <g>
          <path
            d="M32 24 Q22 16 16 25 Q8 38 22 48 Q29 53 33 47 Q42 53 49 41 Q56 28 45 22 Q39 19 32 24Z"
            fill="#df4b42"
            stroke="#a82d2c"
            strokeWidth="1.4"
          />
          <path d="M32 23 Q30 15 35 10" stroke="#76502d" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M34 16 Q43 8 47 16 Q41 23 34 16Z" fill="#4c9b4c" />
        </g>
      )}
      {kind === "eggs" && (
        <g>
          <path
            d="M15 43 Q12 31 21 20 Q28 11 33 22 Q42 11 48 25 Q55 40 45 47 Q36 52 31 46 Q22 53 15 43Z"
            fill="#f7f0dc"
            stroke="#c7bda4"
            strokeWidth="1.5"
          />
          <ellipse cx="25" cy="33" rx="5" ry="7" fill="#fffaf0" />
          <ellipse cx="40" cy="33" rx="5" ry="7" fill="#fffaf0" />
        </g>
      )}
      {kind === "potato" && (
        <g>
          <path
            d="M13 34 Q12 23 23 20 Q31 13 42 22 Q53 27 48 39 Q42 51 28 48 Q16 48 13 34Z"
            fill="#c99a55"
            stroke="#91672f"
            strokeWidth="1.5"
          />
          <circle cx="24" cy="29" r="1.4" fill="#91672f" />
          <circle cx="38" cy="37" r="1.4" fill="#91672f" />
          <circle cx="29" cy="41" r="1.2" fill="#91672f" />
        </g>
      )}
      {kind === "yogurt" && (
        <g>
          <path d="M19 22 H45 L41 48 Q32 54 23 48Z" fill="#f4f8fa" stroke="#aabcc5" strokeWidth="1.5" />
          <path d="M17 18 Q32 14 47 18 L45 24 H19Z" fill="#79bde1" stroke="#498eae" />
          <path d="M24 31 H40 V42 H24Z" fill="#e6f4fa" />
          <text x="32" y="38" fontSize="5" textAnchor="middle" fill="#437e9b">
            JOGHURT
          </text>
        </g>
      )}
      {kind === "butter" && (
        <g>
          <path d="M15 28 L40 19 L50 25 L25 35Z" fill="#ffe48a" stroke="#c3a54a" />
          <path d="M15 28 V43 L25 50 V35Z" fill="#e9c85c" stroke="#c3a54a" />
          <path d="M25 35 L50 25 V41 L25 50Z" fill="#f7d86c" stroke="#c3a54a" />
          <path d="M30 35 L44 30" stroke="#fff0b0" strokeWidth="2" />
        </g>
      )}
      {kind === "produce" && (
        <g>
          <path d="M12 37 Q13 25 25 24 Q35 22 38 34 Q35 45 23 47 Q14 46 12 37Z" fill="#d94b3f" />
          <path d="M30 39 Q32 25 45 27 Q54 29 51 39 Q45 49 35 46Z" fill="#4b9b4d" />
          <path
            d="M17 26 Q12 15 18 15 M21 25 Q26 12 31 17"
            stroke="#4a9b4c"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
          <path d="M28 22 Q34 14 40 18 L36 28Z" fill="#f0a23b" />
        </g>
      )}
      {kind === "cucumber" && (
        <g>
          <path
            d="M12 42 Q14 28 29 20 Q41 14 51 19 Q56 23 50 32 Q40 46 24 49 Q14 50 12 42Z"
            fill="#398b43"
            stroke="#1f6430"
            strokeWidth="1.3"
          />
          <path d="M17 42 Q27 37 39 25" stroke="#73bb62" strokeWidth="3" fill="none" strokeLinecap="round" />
          <g fill="#d5e9a0">
            <circle cx="22" cy="36" r="1" />
            <circle cx="29" cy="31" r="1" />
            <circle cx="37" cy="26" r="1" />
            <circle cx="30" cy="42" r="1" />
            <circle cx="42" cy="34" r="1" />
          </g>
        </g>
      )}
      {kind === "carrot" && (
        <g>
          <path d="M15 25 Q29 18 47 28 L34 49 Q29 54 26 47Z" fill="#f28c28" stroke="#c66c19" />
          <path
            d="M27 25 Q20 12 16 16 M29 25 Q33 9 39 13 M30 25 Q44 16 47 21"
            fill="none"
            stroke="#40934c"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path d="M23 33 L39 35 M25 40 L35 42" stroke="#ffc16e" strokeWidth="2" />
        </g>
      )}
      {kind === "beetroot" && (
        <g>
          <path
            d="M17 29 Q18 18 31 20 Q45 18 47 30 Q46 42 32 48 Q19 43 17 29Z"
            fill="#9f2858"
            stroke="#67183b"
            strokeWidth="1.5"
          />
          <path
            d="M31 22 Q23 12 18 17 M32 22 Q34 9 41 13 M33 22 Q46 15 48 21"
            fill="none"
            stroke="#40934c"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path d="M24 28 Q31 24 39 29" stroke="#d87599" strokeWidth="2" fill="none" />
        </g>
      )}
      {kind === "cabbage" && (
        <g>
          <path
            d="M32 17 Q20 10 16 23 Q7 29 17 40 Q18 51 31 48 Q44 53 49 40 Q58 29 47 22 Q43 11 32 17Z"
            fill="#8eaa65"
            stroke="#526f3b"
            strokeWidth="1.5"
          />
          <path
            d="M32 20 Q25 29 31 46 M18 27 Q27 29 30 37 M46 25 Q37 29 33 37 M20 41 Q27 39 31 34 M44 42 Q38 39 34 34"
            fill="none"
            stroke="#d5e4a9"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      )}
      {kind === "soup" && (
        <g>
          <path d="M19 19 H45 V49 Q32 54 19 49Z" fill="#dce9c5" stroke="#7a9b5b" strokeWidth="1.5" />
          <rect x="17" y="14" width="30" height="7" rx="2" fill="#6b8550" />
          <rect x="23" y="28" width="18" height="14" rx="2" fill="#f5f4df" />
          <path d="M27 35 Q32 29 37 35 Q32 40 27 35Z" fill="#9aa96c" />
        </g>
      )}
      {kind === "tomato" && (
        <g>
          <path
            d="M32 21 Q20 14 14 27 Q9 41 23 48 Q32 53 41 47 Q55 39 49 26 Q43 17 32 21Z"
            fill="#e54438"
            stroke="#b92c24"
          />
          <path d="M32 23 L27 17 L32 20 L38 16 L36 22 L43 23 L36 26 L32 23Z" fill="#3e8b43" />
        </g>
      )}
      {kind === "pepper" && (
        <g>
          <path
            d="M30 20 Q18 16 16 30 Q14 45 24 49 Q29 51 32 45 Q37 52 43 47 Q52 39 47 27 Q43 18 35 22Z"
            fill="#df3935"
            stroke="#a92327"
          />
          <path d="M32 22 Q31 14 36 12" stroke="#3f7e39" strokeWidth="3" fill="none" />
        </g>
      )}
      {kind === "banana" && (
        <g>
          <path
            d="M13 25 Q23 43 42 40 Q49 38 52 31 Q48 48 33 50 Q18 48 11 29Z"
            fill="#f4cf35"
            stroke="#c29a18"
            strokeWidth="1.3"
          />
          <path d="M13 25 L16 22 M50 31 L53 28" stroke="#6e5422" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {kind === "beer" && (
        <g>
          <path
            d="M27 17 H37 V23 Q43 27 43 33 V49 Q32 54 21 49 V33 Q21 27 27 23Z"
            fill="#9a4d20"
            stroke="#713817"
            strokeWidth="1.2"
          />
          <path d="M27 17 H37 V23 H27Z" fill="#d7c5a0" />
          <rect x="27" y="9" width="10" height="8" rx="1" fill="#b9c0c4" />
          <path d="M24 32 H40 V42 H24Z" fill="#e8c15c" />
          <text x="32" y="39" fontSize="5" textAnchor="middle" fill="#74421d">
            BIER
          </text>
        </g>
      )}
      {kind === "juice" && (
        <g>
          <path d="M19 18 L25 10 H41 L46 18 V50 Q32 55 19 50Z" fill="#f7b733" stroke="#cb8417" />
          <path d="M25 10 L29 5 H38 L41 10Z" fill="#f4f7fa" />
          <rect x="28" y="5" width="9" height="5" rx="1" fill="#e4e9ee" />
          <path d="M23 29 H42 V43 H23Z" fill="#fff3cf" />
          <text x="32" y="38" fontSize="5" textAnchor="middle" fill="#995a0a">
            SAFT
          </text>
        </g>
      )}
      {kind === "water" && (
        <g>
          <path d="M25 16 H39 L43 23 L45 49 Q32 54 19 49 L21 23Z" fill="#65b8e8" stroke="#2c83b9" />
          <path d="M25 16 L28 11 H37 L39 16Z" fill="#a9dff7" />
          <rect x="28" y="7" width="9" height="5" rx="1" fill="#2876b1" />
          <path d="M23 30 H41 V42 H23Z" fill="#effaff" />
          <text x="32" y="38" fontSize="5" textAnchor="middle" fill="#2676a7">
            WASSER
          </text>
        </g>
      )}
      {kind === "cereal" && (
        <g>
          <path d="M18 15 L42 11 L49 17 V49 L25 53 L18 47Z" fill="#f4c74c" stroke="#b88622" />
          <path d="M18 15 L42 11 L49 17 L25 22Z" fill="#ffdf73" />
          <rect x="26" y="27" width="17" height="17" rx="2" fill="#e94b37" />
          <text x="34" y="34" fontSize="4" textAnchor="middle" fill="#fff">
            CORN
          </text>
          <text x="34" y="40" fontSize="4" textAnchor="middle" fill="#fff">
            FLAKES
          </text>
        </g>
      )}
      {kind === "milk" && (
        <g>
          <path
            d="M17 17 L25 8 L43 12 L47 19 L47 51 Q32 56 17 51Z"
            fill="#f8fbff"
            stroke="#9db7d1"
            strokeWidth="1.2"
          />
          <path d="M17 17 L25 8 L43 12 L35 20Z" fill="#3d91d5" />
          <path d="M35 20 L47 19 L47 51 L35 54Z" fill="#d8edff" />
          <path d="M20 27 H33 V42 H20Z" fill="#2f83c8" />
          <path d="M23 31 Q26 28 29 31 L29 37 Q26 40 23 37Z" fill="#fff" />
          <text x="36" y="34" fontSize="5" textAnchor="middle" fill="#215a8b">
            1,5 L
          </text>
          <path d="M28 9 L32 5 L41 8 L43 12Z" fill="#e9f3fc" />
          <path d="M28 9 L32 5 L39 7 L35 11Z" fill="#4a9bd8" />
        </g>
      )}
      {kind === "detergent" && (
        <g>
          <path
            d="M24 14 L24 8 Q24 5 28 5 H38 Q42 5 42 9 V14 L47 19 L48 49 Q47 54 41 54 H21 Q16 54 17 48 L19 21Z"
            fill="#287dc7"
            stroke="#15558e"
            strokeWidth="1.2"
          />
          <path d="M24 14 H41 L45 20 H20Z" fill="#69b9f0" />
          <path d="M29 5 H38 V11 H29Z" fill="#f4f6f8" stroke="#cbd5df" />
          <path d="M20 29 Q32 24 45 29 L45 44 Q32 49 20 44Z" fill="#e6f6ff" />
          <text x="32" y="36" fontSize="5.5" fontWeight="bold" textAnchor="middle" fill="#1b5b8c">
            WASCH
          </text>
          <text x="32" y="42" fontSize="4" textAnchor="middle" fill="#1b5b8c">
            KRAFT
          </text>
        </g>
      )}
      {kind === "drink" && (
        <g>
          <path
            d="M27 17 H37 V23 Q43 27 43 33 V49 Q32 54 21 49 V33 Q21 27 27 23Z"
            fill="#3b8a62"
            stroke="#236344"
            strokeWidth="1.2"
          />
          <rect x="27" y="9" width="10" height="8" rx="1" fill="#c7d0d1" />
          <path d="M24 32 H40 V42 H24Z" fill="#e9f4e7" />
          <text x="32" y="39" fontSize="4.2" textAnchor="middle" fill="#285a40">
            GETRÄNK
          </text>
        </g>
      )}
      {kind === "fruit" && (
        <g>
          <path
            d="M31 22 Q23 13 17 23 Q10 37 23 47 Q31 52 35 46 Q47 49 51 35 Q53 23 43 21 Q37 20 33 25Z"
            fill="#e84942"
            stroke="#b92c2c"
            strokeWidth="1"
          />
          <path d="M32 22 Q31 15 36 11" fill="none" stroke="#75502d" strokeWidth="3" strokeLinecap="round" />
          <path d="M34 16 Q43 8 46 16 Q40 22 34 16Z" fill="#4a9d55" />
          <path d="M19 29 Q22 24 27 25" fill="none" stroke="#ffb0a6" strokeWidth="2" />
        </g>
      )}
      {kind === "vegetable" && (
        <g>
          <path d="M17 28 Q31 18 45 29 L37 47 Q31 53 25 47Z" fill="#f28c28" stroke="#c66c19" />
          <path
            d="M29 25 Q22 12 18 16 M31 25 Q34 10 40 13 M32 25 Q45 16 47 21"
            fill="none"
            stroke="#40934c"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path d="M22 33 L40 35 M24 39 L37 41" stroke="#ffc16e" strokeWidth="2" />
        </g>
      )}
      {kind === "bread" && (
        <g>
          <path
            d="M13 35 Q11 22 24 20 Q30 12 38 19 Q51 18 52 32 L48 47 Q32 53 16 46Z"
            fill="#dca45d"
            stroke="#a96f31"
            strokeWidth="1.2"
          />
          <path
            d="M23 25 L28 32 M34 22 L38 29 M43 26 L46 32"
            stroke="#f9d59a"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path d="M18 42 Q32 47 48 42" stroke="#f1c17c" strokeWidth="2" fill="none" />
        </g>
      )}
      {(kind === "chips" || kind === "tortilla-chips") && (
        <g>
          <path
            d="M10 28 L24 15 L51 35 L37 49Z"
            fill={kind === "tortilla-chips" ? "#e7b64e" : "#d7a66c"}
            stroke={kind === "tortilla-chips" ? "#a87420" : "#9c6b35"}
            strokeWidth="1.5"
          />
          <path d="M14 29 L25 19 L46 35 L36 45Z" fill={kind === "tortilla-chips" ? "#f4d27d" : "#e9c58e"} />
          <path
            d="M19 28 L25 23 L30 28 L24 33Z M29 35 L35 29 L41 34 L35 40Z M26 39 L31 35 L35 39 L30 43Z"
            fill={kind === "tortilla-chips" ? "#d28b2f" : "#c98b4e"}
          />
          <path d="M12 27 L24 15 L51 35 L37 49" fill="none" stroke="#8b5a2b" strokeWidth="1.2" />
        </g>
      )}
      {kind === "airfryer" && (
        <g>
          <path
            d="M17 15 Q17 10 23 10 H42 Q48 10 48 16 V43 Q48 49 42 49 H22 Q16 49 16 43Z"
            fill="#4d5c5a"
            stroke="#283b38"
            strokeWidth="1.5"
          />
          <rect x="22" y="17" width="20" height="10" rx="2" fill="#243632" />
          <circle cx="27" cy="22" r="1.3" fill="#a8d6c0" />
          <circle cx="32" cy="22" r="1.3" fill="#a8d6c0" />
          <path d="M21 32 H43 V42 Q32 47 21 42Z" fill="#72827d" stroke="#253b34" />
          <path d="M24 35 Q32 31 40 35" stroke="#b8c8c0" strokeWidth="2" fill="none" />
          <rect x="28" y="50" width="8" height="3" rx="1.5" fill="#273d35" />
        </g>
      )}
      {kind === "jar" && (
        <g>
          <path
            d="M22 18 H42 L44 23 V46 Q32 53 20 46 V23Z"
            fill="#d6e7c5"
            stroke="#658b57"
            strokeWidth="1.5"
          />
          <rect x="20" y="15" width="24" height="7" rx="2" fill="#b8c1c5" stroke="#78868b" />
          <path d="M23 27 H41 V42 Q32 47 23 42Z" fill="#d98b45" />
          <path d="M25 30 Q32 27 39 30" fill="none" stroke="#f3c17d" strokeWidth="2" />
          <text x="32" y="38" fontSize="5" fontWeight="bold" textAnchor="middle" fill="#fff">
            MUS
          </text>
        </g>
      )}
      {kind === "can" && (
        <g>
          <ellipse cx="32" cy="18" rx="15" ry="5" fill="#bfc9ce" stroke="#77878e" />
          <path d="M17 18 V45 Q32 54 47 45 V18" fill="#aab8bf" stroke="#71838b" />
          <path d="M19 25 H45 V40 H19Z" fill="#d9534f" />
          <ellipse cx="32" cy="18" rx="13" ry="3.5" fill="#e8eef0" />
          <text x="32" y="34" fontSize="5" fontWeight="bold" textAnchor="middle" fill="#fff">
            DOSE
          </text>
          <ellipse cx="32" cy="45" rx="15" ry="5" fill="#8b9ba2" />
        </g>
      )}
      {kind === "pasta" && (
        <g>
          <path
            d="M15 17 Q12 14 16 12 L43 20 Q48 22 45 26 L19 18 Q15 18 15 17Z"
            fill="#f5d06c"
            stroke="#b98423"
            strokeWidth="1.2"
          />
          <path
            d="M14 23 Q11 20 15 18 L42 27 Q47 29 44 33 L17 24 Q14 24 14 23Z"
            fill="#f0bc46"
            stroke="#b98423"
            strokeWidth="1.2"
          />
          <path
            d="M13 29 Q10 26 14 24 L41 34 Q46 36 43 40 L16 30 Q13 30 13 29Z"
            fill="#f5d06c"
            stroke="#b98423"
            strokeWidth="1.2"
          />
          <path
            d="M14 36 Q11 33 15 31 L38 40 Q43 42 40 46 L17 37 Q14 37 14 36Z"
            fill="#e6ac35"
            stroke="#b98423"
            strokeWidth="1.2"
          />
          <path
            d="M20 16 L42 23 M18 22 L40 30 M17 28 L39 37 M18 35 L36 43"
            stroke="#fff0b0"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>
      )}
      {kind === "oil" && (
        <g>
          <path d="M27 17 H37 V23 L42 28 V49 Q32 54 22 49 V28 L27 23Z" fill="#b7a92b" stroke="#81751a" />
          <rect x="28" y="10" width="8" height="9" rx="1" fill="#4b7b36" />
          <rect x="27" y="7" width="10" height="4" rx="1" fill="#305b2c" />
          <path d="M24 31 H40 V43 H24Z" fill="#f6e8a4" />
          <text x="32" y="38" fontSize="5" textAnchor="middle" fill="#7b6814">
            ÖL
          </text>
        </g>
      )}
      {kind === "spice" && (
        <g>
          <path d="M20 22 H44 V49 Q32 54 20 49Z" fill="#71954d" stroke="#45672f" />
          <rect x="18" y="17" width="28" height="7" rx="2" fill="#3c5033" />
          <path d="M23 31 H41 V44 H23Z" fill="#dce9c5" />
          <circle cx="28" cy="36" r="2" fill="#536b37" />
          <circle cx="35" cy="40" r="2" fill="#536b37" />
          <text x="32" y="46" fontSize="4" textAnchor="middle" fill="#40542c">
            KRÄUTER
          </text>
        </g>
      )}
      {kind === "coffee" && (
        <g>
          <path d="M20 20 L43 15 L48 20 V47 L25 53 L20 48Z" fill="#b98653" stroke="#80512e" />
          <path d="M20 20 L43 15 L48 20 L25 26Z" fill="#e1bd8c" />
          <path d="M25 26 V53 L20 48 V20Z" fill="#8b5d37" />
          <rect x="27" y="31" width="16" height="12" rx="2" fill="#f7e6c9" />
          <text x="35" y="39" fontSize="5" textAnchor="middle" fill="#6d4329">
            KAFFEE
          </text>
        </g>
      )}
      {kind === "sweet" && (
        <g>
          <path d="M13 29 L25 18 L37 29 L25 40Z" fill="#70402f" />
          <path d="M25 40 L37 29 L49 40 L37 51Z" fill="#4e2b25" />
          <path d="M25 18 L37 8 L49 19 L37 29Z" fill="#8b5137" />
          <path d="M17 29 L25 22 L33 29 L25 36Z" fill="#a96a49" />
          <path d="M30 40 L37 34 L44 40 L37 46Z" fill="#b67c4c" />
        </g>
      )}
      {kind === "pet" && (
        <g>
          <ellipse cx="32" cy="42" rx="19" ry="8" fill="#7b8586" />
          <path d="M16 38 Q20 26 32 29 Q44 26 48 38 L45 44 H19Z" fill="#a5b1b1" stroke="#687677" />
          <circle cx="32" cy="34" r="7" fill="#d2d9d9" />
          <circle cx="25" cy="29" r="4" fill="#d2d9d9" />
          <circle cx="39" cy="29" r="4" fill="#d2d9d9" />
        </g>
      )}
      {kind === "tool" && (
        <g>
          <path
            d="M17 20 Q23 10 31 17 L26 23 L32 29 L38 23 L44 29 L28 45 L22 39 L17 45 L12 40 L26 26Z"
            fill="#7c8c91"
            stroke="#4c5c60"
          />
          <path d="M29 35 L43 49 Q47 53 51 48 Q53 44 49 41 L36 28Z" fill="#d17b38" stroke="#9a4f1b" />
        </g>
      )}
      {kind === "hygiene" && (
        <g>
          <path d="M20 25 Q20 19 26 19 H39 Q45 19 45 25 V49 Q32 54 20 49Z" fill="#f5f8f8" stroke="#c3d0d2" />
          <ellipse cx="32.5" cy="20" rx="6.5" ry="3" fill="#e3ebec" stroke="#c3d0d2" />
          <path d="M23 31 H42 V43 H23Z" fill="#b5dce8" />
          <text x="32" y="39" fontSize="5" textAnchor="middle" fill="#426f7b">
            HYGIENE
          </text>
        </g>
      )}
      {kind === "electronics" && (
        <g>
          <rect x="21" y="15" width="22" height="38" rx="4" fill="#444e53" stroke="#222a2e" />
          <rect x="24" y="19" width="16" height="27" rx="2" fill="#d6e3e6" />
          <path d="M29 26 L35 26 L35 38 L29 38Z" fill="#e0b443" />
          <rect x="28" y="48" width="8" height="2" rx="1" fill="#aeb9bc" />
        </g>
      )}
      {kind === "cheese" && (
        <g>
          <path d="M13 39 L32 20 L52 34 L52 47 L13 47Z" fill="#f4c94f" stroke="#b68b20" strokeWidth="1.2" />
          <path d="M13 39 L32 20 L32 47 L13 47Z" fill="#ffe17a" />
          <circle cx="27" cy="34" r="2.5" fill="#d9a92d" />
          <circle cx="40" cy="39" r="2" fill="#d9a92d" />
          <circle cx="23" cy="43" r="1.7" fill="#d9a92d" />
        </g>
      )}
      {kind === "lettuce" && (
        <g>
          <path
            d="M32 17 Q20 10 17 24 Q7 29 17 40 Q17 52 31 48 Q43 54 48 41 Q58 31 46 23 Q44 12 32 17Z"
            fill="#69b85a"
            stroke="#378644"
            strokeWidth="1.2"
          />
          <path
            d="M32 20 Q25 29 31 46 M18 28 Q27 29 30 37 M45 25 Q36 29 33 37 M20 42 Q28 39 31 34 M44 43 Q38 39 34 34"
            fill="none"
            stroke="#b9e59a"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      )}
      {kind === "toiletroll" && (
        <g>
          <path d="M20 21 Q32 14 44 21 V47 Q32 54 20 47Z" fill="#f7faf9" stroke="#b9c8c8" strokeWidth="1.2" />
          <ellipse cx="32" cy="21" rx="12" ry="5" fill="#fff" stroke="#b9c8c8" />
          <ellipse cx="32" cy="21" rx="4" ry="2.2" fill="#d5dfdf" />
          <path d="M20 28 Q32 34 44 28 M20 35 Q32 41 44 35" fill="none" stroke="#d5e2e2" strokeWidth="1.5" />
        </g>
      )}
      {kind === "kitchenroll" && (
        <g>
          <path d="M24 15 Q32 10 40 15 V48 Q32 54 24 48Z" fill="#fffdf7" stroke="#d5cdb8" strokeWidth="1.2" />
          <ellipse cx="32" cy="15" rx="8" ry="4" fill="#fff" stroke="#d5cdb8" />
          <ellipse cx="32" cy="15" rx="2.5" ry="1.5" fill="#d5cdb8" />
          <path d="M25 25 H39 M25 32 H39 M25 39 H39" stroke="#d8d0bd" strokeWidth="1.5" />
          <path d="M32 11 V5" stroke="#9d8f76" strokeWidth="2" />
        </g>
      )}
      {kind === "hairspray" && (
        <g>
          <path
            d="M25 18 H41 L44 24 V49 Q33 54 21 49 V24Z"
            fill="#d7edf0"
            stroke="#7ca6ae"
            strokeWidth="1.5"
          />
          <path d="M28 18 V12 H39 V18" fill="#a9c8ce" stroke="#6f969e" />
          <rect x="29" y="8" width="10" height="5" rx="1" fill="#f1f5f5" stroke="#8daeb3" />
          <rect x="23" y="29" width="19" height="13" rx="2" fill="#f9fcfc" />
          <text x="32.5" y="37" fontSize="4.2" textAnchor="middle" fill="#4d7880">
            SPRAY
          </text>
        </g>
      )}
      {kind === "soap" && (
        <g>
          <path
            d="M24 23 Q24 18 29 18 H39 Q44 18 44 23 V49 Q33 54 21 49Z"
            fill="#d9eef0"
            stroke="#7ba8a8"
            strokeWidth="1.5"
          />
          <path d="M29 18 V13 H39 V18" fill="#b6d3d5" stroke="#7ba8a8" />
          <path d="M32 13 V9 H43 V12" fill="none" stroke="#7ba8a8" strokeWidth="2" />
          <rect x="23" y="30" width="19" height="12" rx="2" fill="#f9ffff" />
          <text x="32.5" y="37" fontSize="4.5" textAnchor="middle" fill="#4c8585">
            SEIFE
          </text>
        </g>
      )}
      {kind === "tissues" && (
        <g>
          <path d="M14 28 L32 19 L50 28 V47 L32 55 L14 47Z" fill="#dce9ef" stroke="#92aab5" />
          <path d="M14 28 L32 36 L50 28 M32 36 V55" fill="none" stroke="#92aab5" />
          <path d="M24 25 Q32 14 40 25 Q38 31 32 32 Q26 31 24 25Z" fill="#fff" stroke="#b9cbd1" />
          <text x="32" y="43" fontSize="4.5" textAnchor="middle" fill="#557d8d">
            TÜCHER
          </text>
        </g>
      )}
      {kind === "toilet-cleaner" && (
        <g>
          <path
            d="M25 18 H39 L43 24 L46 47 Q33 54 20 47 L23 24Z"
            fill="#b9d9e9"
            stroke="#6a9db4"
            strokeWidth="1.5"
          />
          <path d="M25 18 L27 10 H39 L42 18Z" fill="#f1f6f8" stroke="#6a9db4" />
          <path d="M28 10 V6 H39 V10" fill="#d5e7ed" stroke="#6a9db4" />
          <rect x="24" y="30" width="18" height="12" rx="2" fill="#f7fbfd" />
          <text x="33" y="37" fontSize="4.2" textAnchor="middle" fill="#356b87">
            WC
          </text>
        </g>
      )}
      {kind === "bamboo-shoots" && (
        <g>
          <path d="M18 45 Q15 31 25 20 L30 43Z" fill="#8fb85a" stroke="#4d813e" />
          <path d="M29 47 Q25 29 36 13 L39 45Z" fill="#b5cf72" stroke="#6e9849" />
          <path d="M38 46 Q36 32 47 24 L46 48Z" fill="#77a64d" stroke="#4d813e" />
          <path d="M22 32 L28 34 M31 27 L37 29 M39 35 L45 36" stroke="#dce9a5" strokeWidth="2" />
        </g>
      )}
      {kind === "mushroom" && (
        <g>
          <path d="M13 32 Q15 15 32 15 Q49 15 51 32Z" fill="#d8c6a7" stroke="#a28c6b" strokeWidth="1.5" />
          <path d="M27 31 H37 L40 47 Q32 52 24 47Z" fill="#f3eee3" stroke="#b7aa95" />
          <path d="M17 31 Q32 36 47 31" fill="none" stroke="#a28c6b" strokeWidth="1.5" />
        </g>
      )}
      {kind === "candle" && (
        <g>
          <path d="M19 25 Q32 20 45 25 V48 Q32 54 19 48Z" fill="#e7d9bd" stroke="#b6a27e" strokeWidth="1.5" />
          <ellipse cx="32" cy="25" rx="13" ry="4" fill="#f5ebd7" stroke="#b6a27e" />
          <path d="M32 21 V16" stroke="#75634a" strokeWidth="1.5" />
          <path d="M32 16 Q26 10 32 6 Q38 11 32 16Z" fill="#f1a33c" stroke="#ce7c23" />
        </g>
      )}
      {kind === "edamame" && (
        <g>
          <path
            d="M12 37 Q16 18 35 17 Q49 17 52 27 Q48 43 28 47 Q16 47 12 37Z"
            fill="#7eaa4e"
            stroke="#4b7b32"
            strokeWidth="1.5"
          />
          <path d="M17 36 Q24 28 35 25 Q42 24 47 28" fill="none" stroke="#b8d77b" strokeWidth="2" />
          <ellipse
            cx="25"
            cy="34"
            rx="4"
            ry="6"
            transform="rotate(35 25 34)"
            fill="#d8e9a4"
            stroke="#6b9940"
          />
          <ellipse
            cx="36"
            cy="29"
            rx="4"
            ry="6"
            transform="rotate(35 36 29)"
            fill="#d8e9a4"
            stroke="#6b9940"
          />
        </g>
      )}
      {kind === "cocoa" && (
        <g>
          <path d="M18 23 L42 17 L49 23 V48 L25 53 L18 47Z" fill="#a66a43" stroke="#70452d" />
          <path d="M18 23 L42 17 L49 23 L25 29Z" fill="#d5a16e" />
          <rect x="25" y="32" width="19" height="13" rx="2" fill="#f3e1c7" />
          <text x="34.5" y="40" fontSize="5" fontWeight="bold" textAnchor="middle" fill="#70452d">
            KAKAO
          </text>
          <path d="M29 12 Q34 8 39 13 L37 20 L31 21Z" fill="#6f432d" />
        </g>
      )}
      {kind === "mayo" && (
        <g>
          <path d="M20 19 L44 19 L47 48 Q32 55 17 48Z" fill="#f4e7b0" stroke="#b99d53" strokeWidth="1.5" />
          <rect x="22" y="13" width="20" height="8" rx="2" fill="#e7e9ec" stroke="#9ba5ad" />
          <rect x="21" y="30" width="24" height="12" rx="2" fill="#fff8e2" />
          <text x="33" y="38" fontSize="6" textAnchor="middle" fill="#8d7437" fontWeight="700">
            MAYO
          </text>
        </g>
      )}
      {kind === "mouthwash" && (
        <g>
          <path d="M25 18 L39 18 L42 47 Q32 53 22 47Z" fill="#8bd3d0" stroke="#398f8c" strokeWidth="1.5" />
          <rect x="27" y="11" width="10" height="8" rx="2" fill="#f1f4f4" stroke="#9aa" />
          <rect x="24" y="29" width="16" height="11" rx="2" fill="#f6ffff" />
          <text x="32" y="36" fontSize="4.3" textAnchor="middle" fill="#267c7a" fontWeight="700">
            MUND
          </text>
        </g>
      )}
      {kind === "sauce" && (
        <g>
          <path d="M23 20 L41 20 L44 47 Q32 53 20 47Z" fill="#f3e6b0" stroke="#b6a05c" strokeWidth="1.5" />
          <rect x="27" y="13" width="10" height="8" rx="2" fill="#d7dce0" />
          <rect x="22" y="30" width="20" height="11" rx="2" fill="#fff8e8" />
          <text x="32" y="37" fontSize="5" textAnchor="middle" fill="#8b5d2c" fontWeight="700">
            SAUCE
          </text>
        </g>
      )}
      {kind === "rice" && (
        <g>
          <path d="M19 24 L45 24 L42 48 Q32 54 22 48Z" fill="#e8d6a8" stroke="#b69a62" strokeWidth="1.5" />
          <path d="M19 24 L32 16 L45 24" fill="#f4e8c6" stroke="#b69a62" strokeWidth="1.5" />
          <path d="M25 34 Q32 28 39 34 Q32 40 25 34Z" fill="#fffdf0" />
          <text x="32" y="44" fontSize="5" textAnchor="middle" fill="#80683d" fontWeight="700">
            REIS
          </text>
        </g>
      )}
      {kind === "box" && (
        <g>
          <path d="M14 25 L32 15 L51 25 L32 36Z" fill="#d5a66d" stroke="#9e7447" />
          <path d="M14 25 V44 L32 55 V36Z" fill="#bd8b51" stroke="#9e7447" />
          <path d="M32 36 L51 25 V44 L32 55Z" fill="#e4bd88" stroke="#9e7447" />
          <path d="M27 20 L46 30 M32 36 V48" stroke="#a87943" strokeWidth="1.5" />
        </g>
      )}
      {kind === "tomato-can" && (
        <g>
          <path d="M20 17 H44 L47 48 Q32 54 17 48Z" fill="#d84b3f" stroke="#9e3029" strokeWidth="1.5" />
          <rect x="19" y="14" width="26" height="6" rx="2" fill="#aeb8bb" />
          <rect x="21" y="28" width="22" height="13" rx="2" fill="#fff1d8" />
          <path d="M32 30 Q25 26 25 33 Q27 39 32 37 Q38 40 40 33 Q40 27 32 30Z" fill="#d84b3f" />
          <text x="32" y="46" fontSize="4" textAnchor="middle" fill="#fff">
            TOMATE
          </text>
        </g>
      )}
      {kind === "broccoli" && (
        <g>
          <path d="M20 35 L25 49 H39 L44 35Z" fill="#6c9d43" />
          <circle cx="22" cy="29" r="9" fill="#347c43" />
          <circle cx="32" cy="23" r="11" fill="#3d914b" />
          <circle cx="43" cy="30" r="9" fill="#2f7540" />
          <circle cx="31" cy="31" r="9" fill="#4da457" />
        </g>
      )}
      {kind === "cauliflower" && (
        <g>
          <path d="M22 37 L26 49 H38 L42 37Z" fill="#6c9d43" />
          <circle cx="22" cy="31" r="8" fill="#f2f0df" stroke="#c8c6b3" />
          <circle cx="31" cy="24" r="10" fill="#fffdf0" stroke="#c8c6b3" />
          <circle cx="42" cy="31" r="8" fill="#f2f0df" stroke="#c8c6b3" />
          <circle cx="31" cy="33" r="8" fill="#f8f6e8" stroke="#c8c6b3" />
        </g>
      )}
      {kind === "spinach" && (
        <g>
          <path d="M32 48 Q9 38 17 19 Q34 20 32 48Z" fill="#3f8d4a" stroke="#276b35" />
          <path d="M32 48 Q53 37 46 18 Q29 20 32 48Z" fill="#5ba85b" stroke="#276b35" />
          <path d="M32 48 L22 27 M32 48 L40 26" stroke="#c4e0a4" strokeWidth="1.5" />
        </g>
      )}
      {kind === "peas" && (
        <g>
          <path
            d="M13 37 Q25 17 49 24 Q53 39 32 46 Q18 47 13 37Z"
            fill="#6eb85a"
            stroke="#3f8a3a"
            strokeWidth="1.5"
          />
          <circle cx="23" cy="36" r="4" fill="#a6d77a" />
          <circle cx="32" cy="32" r="4" fill="#a6d77a" />
          <circle cx="41" cy="29" r="4" fill="#a6d77a" />
        </g>
      )}
      {kind === "corn" && (
        <g>
          <path
            d="M25 17 Q32 11 39 17 L40 43 Q32 53 24 43Z"
            fill="#f4d34d"
            stroke="#b79a25"
            strokeWidth="1.5"
          />
          <path
            d="M25 39 Q14 33 17 23 Q24 28 27 36 M39 39 Q50 32 46 23 Q40 28 37 36"
            fill="#4d994b"
            stroke="#34753a"
            strokeWidth="1.5"
          />
          <path d="M28 21 V42 M33 18 V45 M37 21 V42" stroke="#ffe98a" strokeWidth="1.5" />
        </g>
      )}
      {kind === "onion" && (
        <g>
          <path
            d="M32 15 Q20 24 19 35 Q20 48 32 50 Q44 48 45 35 Q44 24 32 15Z"
            fill="#d6b0ce"
            stroke="#986b98"
            strokeWidth="1.5"
          />
          <path d="M32 16 Q28 10 30 8 M32 16 Q37 10 38 8" stroke="#6e984d" strokeWidth="2" fill="none" />
          <path d="M25 27 Q20 37 28 44 M38 26 Q44 36 36 44" stroke="#f0d9ec" strokeWidth="2" fill="none" />
        </g>
      )}
      {kind === "garlic" && (
        <g>
          <path
            d="M32 19 Q24 12 20 24 Q12 29 19 41 Q25 50 32 44 Q39 50 45 41 Q52 29 44 24 Q40 12 32 19Z"
            fill="#f4eddb"
            stroke="#c7bba3"
            strokeWidth="1.5"
          />
          <path
            d="M32 20 V44 M24 24 Q22 34 28 42 M40 24 Q42 34 36 42"
            stroke="#d7cbb4"
            strokeWidth="1.5"
            fill="none"
          />
        </g>
      )}
      {kind === "deodorant" && (
        <g>
          <path d="M24 22 H40 L43 49 Q32 53 21 49Z" fill="#8fc5dc" stroke="#4b8ca7" strokeWidth="1.5" />
          <rect x="27" y="14" width="10" height="8" rx="2" fill="#cbd3d7" />
          <rect x="22" y="31" width="20" height="10" rx="2" fill="#f5fbff" />
          <text x="32" y="38" fontSize="5" textAnchor="middle" fill="#3e7f98">
            DEO
          </text>
        </g>
      )}
      {kind === "body-wash" && (
        <g>
          <path d="M24 23 H40 L43 49 Q32 53 21 49Z" fill="#9ac9e6" stroke="#528bad" strokeWidth="1.5" />
          <path d="M28 16 H37 V23 H28Z" fill="#e7eef1" stroke="#9aabb1" />
          <path d="M34 16 Q40 13 43 16" stroke="#9aabb1" strokeWidth="2" fill="none" />
          <rect x="22" y="31" width="20" height="10" rx="2" fill="#f4fbff" />
          <text x="32" y="38" fontSize="4.5" textAnchor="middle" fill="#3e7f98">
            PFLEGE
          </text>
        </g>
      )}
      {kind === "toothbrush" && (
        <g>
          <rect x="29" y="26" width="6" height="25" rx="3" fill="#4c9dc2" />
          <rect x="26" y="13" width="12" height="15" rx="3" fill="#d8edf5" stroke="#5d9eb7" />
          <path d="M28 15 V22 M31 15 V22 M34 15 V22 M37 15 V22" stroke="#4c9dc2" strokeWidth="1.5" />
        </g>
      )}
      {kind === "toothpaste" && (
        <g>
          <path d="M22 18 H42 L39 44 Q32 49 25 44Z" fill="#f4f7f8" stroke="#8ca8b3" strokeWidth="1.5" />
          <rect x="27" y="44" width="10" height="6" rx="1" fill="#7bb7d2" />
          <path d="M24 27 H40 V36 H24Z" fill="#8dc7e0" />
          <text x="32" y="33" fontSize="4.5" textAnchor="middle" fill="#285b70">
            ZAHN
          </text>
        </g>
      )}
      {kind === "sponge" && (
        <g>
          <rect
            x="13"
            y="23"
            width="38"
            height="24"
            rx="6"
            fill="#f0d45b"
            stroke="#c2a52b"
            strokeWidth="1.5"
          />
          <rect x="13" y="23" width="38" height="9" rx="5" fill="#4c9361" />
          <circle cx="22" cy="38" r="1" fill="#d1b638" />
          <circle cx="31" cy="42" r="1" fill="#d1b638" />
          <circle cx="41" cy="37" r="1" fill="#d1b638" />
        </g>
      )}
      {kind === "tampons" && (
        <g>
          <rect
            x="18"
            y="18"
            width="28"
            height="32"
            rx="4"
            fill="#f6f2f4"
            stroke="#c8b9c2"
            strokeWidth="1.5"
          />
          <rect x="22" y="23" width="20" height="7" rx="2" fill="#d9a9c4" />
          <path d="M26 36 H38 M26 40 H38" stroke="#d9a9c4" strokeWidth="2" strokeLinecap="round" />
          <text x="32" y="47" fontSize="4.5" textAnchor="middle" fill="#80536e">
            TAMPON
          </text>
        </g>
      )}
      {kind === "bag" && (
        <g>
          <path d="M20 23 H44 L48 49 H16Z" fill="#e7dfc9" stroke="#a99c7e" strokeWidth="1.5" />
          <path d="M25 23 Q25 13 32 13 Q39 13 39 23" fill="none" stroke="#a99c7e" strokeWidth="2.5" />
          <path d="M22 31 H42" stroke="#c2b697" strokeWidth="2" />
        </g>
      )}
      {kind === "generic" && (
        <g>
          <rect
            x="17"
            y="17"
            width="30"
            height="34"
            rx="5"
            fill="#dce8e1"
            stroke="#789687"
            strokeWidth="1.5"
          />
          <path d="M24 29 H40 M24 35 H37 M24 41 H34" stroke="#5b8170" strokeWidth="2" strokeLinecap="round" />
          <circle cx="32" cy="23" r="2" fill="#5b8170" />
        </g>
      )}
      <text x="32" y="61" fontSize="4.2" fontWeight="700" textAnchor="middle" fill="#254b35">
        {label[kind]}
      </text>
    </svg>
  );
}
