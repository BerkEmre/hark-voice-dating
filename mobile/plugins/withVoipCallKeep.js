const {
  withAppDelegate,
  withDangerousMod,
  withEntitlementsPlist,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function withVoipCallKeep(config) {
  // 1. Ensure aps-environment entitlement is set for push/VoIP
  config = withEntitlementsPlist(config, (mod) => {
    if (!mod.modResults['aps-environment']) {
      mod.modResults['aps-environment'] = 'production';
    }
    return mod;
  });

  // 2. Add bridging header imports for RNCallKeep and RNVoipPushNotificationManager
  config = withDangerousMod(config, [
    'ios',
    async (mod) => {
      const iosRoot = mod.modRequest.platformProjectRoot;
      const projectName = mod.modRequest.projectName;
      const bridgingHeaderPath = path.join(
        iosRoot,
        projectName,
        `${projectName}-Bridging-Header.h`,
      );

      if (fs.existsSync(bridgingHeaderPath)) {
        let content = fs.readFileSync(bridgingHeaderPath, 'utf8');
        if (!content.includes('RNCallKeep.h')) {
          content += '\n#import "RNCallKeep.h"\n';
        }
        if (!content.includes('RNVoipPushNotificationManager.h')) {
          content += '#import "RNVoipPushNotificationManager.h"\n';
        }
        fs.writeFileSync(bridgingHeaderPath, content, 'utf8');
      }

      return mod;
    },
  ]);

  // 3. Inject PushKit + CallKit delegate into AppDelegate.swift
  config = withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== 'swift') {
      return mod;
    }

    let src = mod.modResults.contents;

    if (!src.includes('import PushKit')) {
      src = src.replace('import React\n', 'import React\nimport PushKit\n');
    }

    if (!src.includes('PKPushRegistryDelegate')) {
      src = src.replace(
        'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {',
        'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider, PKPushRegistryDelegate {',
      );
    }

    if (!src.includes('RNVoipPushNotificationManager.voipRegistration()')) {
      src = src.replace(
        'return super.application(application, didFinishLaunchingWithOptions: launchOptions)',
        'RNVoipPushNotificationManager.voipRegistration()\n    return super.application(application, didFinishLaunchingWithOptions: launchOptions)',
      );
    }

    if (!src.includes('didReceiveIncomingPushWith')) {
      const delegateMethods = `
  public func pushRegistry(
    _ registry: PKPushRegistry,
    didUpdate credentials: PKPushCredentials,
    for type: PKPushType
  ) {
    RNVoipPushNotificationManager.didUpdate(credentials, forType: type.rawValue)
  }

  public func pushRegistry(
    _ registry: PKPushRegistry,
    didInvalidatePushTokenFor type: PKPushType
  ) {
    RNVoipPushNotificationManager.didInvalidatePushToken(forType: type.rawValue)
  }

  public func pushRegistry(
    _ registry: PKPushRegistry,
    didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    let dict = payload.dictionaryPayload
    let uuid = (dict["callUuid"] as? String) ?? (dict["uuid"] as? String) ?? UUID().uuidString.lowercased()
    let callerName = (dict["opponentNickname"] as? String) ?? "Hark Match"

    RNVoipPushNotificationManager.addCompletionHandler(uuid, completionHandler: completion)
    RNVoipPushNotificationManager.didReceiveIncomingPush(with: payload, forType: type.rawValue)

    RNCallKeep.reportNewIncomingCall(
      uuid,
      handle: callerName,
      handleType: "generic",
      hasVideo: false,
      localizedCallerName: callerName,
      supportsHolding: false,
      supportsDTMF: false,
      supportsGrouping: false,
      supportsUngrouping: false,
      fromPushKit: true,
      payload: dict,
      withCompletionHandler: completion
    )
  }
`;
      src = src.replace(
        '    return super.application(application, didFinishLaunchingWithOptions: launchOptions)\n  }\n}',
        `    return super.application(application, didFinishLaunchingWithOptions: launchOptions)\n  }\n${delegateMethods}}`,
      );
    }

    mod.modResults.contents = src;
    return mod;
  });

  return config;
}

module.exports = withVoipCallKeep;
