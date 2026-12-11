const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING =
  /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;

const UNSIGNED_OR_DEBUG =
  "signingConfig System.getenv('ANDROID_UNSIGNED_RELEASE') == 'true' ? null : signingConfigs.debug";

/**
 * Lets CI build an unsigned release bundle by setting ANDROID_UNSIGNED_RELEASE=true.
 * .github/workflows/android-release.yml then signs it with jarsigner in its own step,
 * so Gradle and the build's plugins never see the upload keystore or its passwords.
 * Without the variable, release builds keep Expo's debug signing for local testing.
 */
function withUnsignedReleaseBuild(config) {
  return withAppBuildGradle(config, (config) => {
    const gradle = config.modResults.contents;
    if (gradle.includes('ANDROID_UNSIGNED_RELEASE')) {
      return config;
    }
    if (!RELEASE_SIGNING.test(gradle)) {
      throw new Error('withUnsignedReleaseBuild: no debug signingConfig in the release build type');
    }
    config.modResults.contents = gradle.replace(RELEASE_SIGNING, `$1${UNSIGNED_OR_DEBUG}`);
    return config;
  });
}

module.exports = withUnsignedReleaseBuild;
