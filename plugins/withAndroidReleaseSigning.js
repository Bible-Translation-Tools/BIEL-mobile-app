const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// withAndroidReleaseSigning';

const RELEASE_SIGNING_CONFIG = `
        release { ${MARKER}
            def keystorePath = System.getenv('ANDROID_KEYSTORE_PATH')
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ANDROID_KEY_ALIAS')
                keyPassword System.getenv('ANDROID_KEY_PASSWORD')
            }
        }`;

const RELEASE_SIGNING_LINE =
  "signingConfig System.getenv('ANDROID_KEYSTORE_PATH') ? signingConfigs.release : signingConfigs.debug";

/**
 * Signs release builds with the upload keystore when ANDROID_KEYSTORE_PATH (plus
 * ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD) is set, as in
 * .github/workflows/android-release.yml. Without it, release builds keep Expo's
 * debug signing so local and CI test builds still work.
 */
function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (config) => {
    let gradle = config.modResults.contents;
    if (gradle.includes(MARKER)) return config;

    const signingConfigs = /signingConfigs\s*\{/;
    if (!signingConfigs.test(gradle)) {
      throw new Error('withAndroidReleaseSigning: no signingConfigs block in app/build.gradle');
    }
    gradle = gradle.replace(signingConfigs, (match) => `${match}${RELEASE_SIGNING_CONFIG}`);

    const releaseSigning =
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
    if (!releaseSigning.test(gradle)) {
      throw new Error(
        'withAndroidReleaseSigning: no debug signingConfig in the release build type',
      );
    }
    gradle = gradle.replace(releaseSigning, `$1${RELEASE_SIGNING_LINE}`);

    config.modResults.contents = gradle;
    return config;
  });
}

module.exports = withAndroidReleaseSigning;
