const { getDefaultConfig } = require("expo/metro-config");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// WatermelonDB ships .cjs entry points; Metro handles them but we make the resolution explicit.
config.resolver.sourceExts.push("cjs");

module.exports = config;
