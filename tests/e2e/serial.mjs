const NAMES = ['freezeip', 'learnconvert', 'listfix', 'restore', 'v128', 'v130', 'l237', 'names', 'restart', 'login', 'offload', 'z-results', 'pick'];

export const SERIAL = NAMES.map((n) => new RegExp(`[\\\\/]${n}\\.spec\\.mjs$`));
