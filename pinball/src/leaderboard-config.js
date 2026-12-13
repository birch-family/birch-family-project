// Shared family leaderboard: the family's Firebase Realtime Database (the same one Foam Blitz,
// Open Roadster and Crawl Night use). The address is not a secret: what can be read or written
// there is limited by pinball/firebase-rules.json, and a family board can only be found with the
// family passcode, which each person types in once on their device and which is never stored in
// this repository. Set it to '' and the game keeps scores on each device only.
export const LEADERBOARD_DB = 'https://rpg-gamemaster-default-rtdb.firebaseio.com';
