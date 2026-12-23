// Expo finds the workspace root by itself. `@/…` inside shared/ has to mean this app's own files, so say so here.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const usual = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  const next = usual ?? context.resolveRequest;
  return next(context, name.startsWith('@/') ? path.join(__dirname, 'src', name.slice(2)) : name, platform);
};
module.exports = config;
