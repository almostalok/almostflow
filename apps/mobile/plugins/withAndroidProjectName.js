const { withSettingsGradle } = require("expo/config-plugins");

module.exports = function withAndroidProjectName(config) {
  return withSettingsGradle(config, (result) => {
    // Gradle project names cannot end in a period, but the Android label can.
    const declaration = 'rootProject.name = "almostflow"';
    const rootProjectName = /^[ \t]*rootProject\.name[ \t]*=[^\r\n]*$/m;
    const settings = result.modResults.contents;
    result.modResults.contents = rootProjectName.test(settings)
      ? settings.replace(rootProjectName, declaration)
      : settings + "\n" + declaration + "\n";
    return result;
  });
};
