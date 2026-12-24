module.exports = function (api) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
    // WatermelonDB models use legacy decorators (@field, @text, @date, @relation).
    plugins: [["@babel/plugin-proposal-decorators", { legacy: true }]],
  };
};
