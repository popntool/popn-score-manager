// Values shared between screens. Anything used by a single screen lives in that screen's module.
export const state = {
  // All charts of the selected game version, including charts without a record.
  scores: [],
  scorePage: 1,
  classGroup: "current",
  scoreDataDirty: true,
  // Everyone in the selected version, and the part of it that matches the search.
  allUsers: [],
  userRows: [],
  userPage: 1,
  userRequest: 0,
  rivals: [],
  myUserId: null,
  isAdmin: false,
  popnClass: null,
  gameVersions: [],
  selectedGameVersion: null,
};
