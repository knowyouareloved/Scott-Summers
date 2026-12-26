import { game } from "./play.js";
game(document.getElementById("game"), { home: document.documentElement.lang === "ja" ? "" : "home/", first: true });
