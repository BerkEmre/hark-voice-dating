import { registerRootComponent } from 'expo';
import { registerGlobals } from '@livekit/react-native';

import App from './App';
import { registerAndroidFcmBackgroundHandler } from './src/services/callNotificationService';

registerGlobals();
void registerAndroidFcmBackgroundHandler();

registerRootComponent(App);
