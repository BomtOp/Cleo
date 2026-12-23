// Generated from tokens.json. Change values there. Works in Next.js and React Native.
export const tokens = {
  "color": {
    "paper": "#FFF4DA",
    "ink": "#1B1830",
    "card": "#FFFFFF",
    "lead": "#FF9330",
    "ready": "#27A8FF",
    "trouble": "#FF6FB1",
    "sand": "#FFE3A6",
    "line": "#E9DDC0",
    "mute": "#4A4562"
  },
  "font": {
    "loud": "Bangers, Impact, sans-serif",
    "body": "Figtree, system-ui, sans-serif"
  },
  "type": {
    "hero": {
      "size": 46,
      "wide": 72,
      "line": 1,
      "font": "loud"
    },
    "title": {
      "size": 30,
      "wide": 34,
      "line": 1,
      "font": "loud"
    },
    "lead": {
      "size": 17,
      "wide": 19,
      "line": 1.4,
      "weight": 600
    },
    "body": {
      "size": 16,
      "wide": 16,
      "line": 1.45,
      "weight": 500
    },
    "button": {
      "size": 18,
      "wide": 18,
      "line": 1.1,
      "weight": 800
    },
    "small": {
      "size": 14.5,
      "wide": 14.5,
      "line": 1.3,
      "weight": 600
    }
  },
  "space": {
    "1": 4,
    "2": 8,
    "3": 12,
    "4": 18,
    "5": 28,
    "6": 44
  },
  "radius": {
    "tag": 12,
    "button": 18,
    "card": 22,
    "dock": 26,
    "pill": 99
  },
  "outline": {
    "fine": 2.5,
    "card": 3.5,
    "ground": 4
  },
  "shadow": {
    "button": [
      4,
      4
    ],
    "card": [
      5,
      5
    ]
  },
  "size": {
    "tap": 48,
    "button": 54,
    "dock": 70,
    "page": 1140,
    "wideFrom": 1000
  },
  "spring": {
    "move": {
      "damping": 1,
      "response": 0.4
    },
    "slide": {
      "damping": 1,
      "response": 0.45
    },
    "drop": {
      "damping": 0.78,
      "response": 0.42
    },
    "pop": {
      "damping": 0.5,
      "response": 0.35
    },
    "wobble": {
      "damping": 0.35,
      "response": 0.6
    },
    "string": {
      "damping": 0.32,
      "response": 0.5
    }
  },
  "time": {
    "press": 90,
    "fade": 200,
    "swap": 250
  }
} as const;

/** Physics numbers for Motion (web) or Reanimated (app), from damping ratio + response. Mass is 1. */
export function spring(name: keyof typeof tokens.spring) {
  const { damping, response } = tokens.spring[name];
  const w = (2 * Math.PI) / response;
  return { mass: 1, stiffness: w * w, damping: 2 * damping * w };
}
