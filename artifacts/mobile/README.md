     # Developer Guide

## Native Module Requirements

This project utilizes native libraries such as `react-native-purchases` and `react-native-health` that are **not supported by standard Expo Go**. Attempting to run the app in the standard Expo Go client will result in missing native module errors.

## Building a Custom Dev Client

To develop and test on your device or simulator, you must build a custom development client using Expo Application Services (EAS).

1. **Install EAS CLI**:
   ```bash
   npm install -g eas-cli
   ```

2. **Login to Expo**:
   ```bash
   eas login
   ```

3. **Build the Development Client**:
   For iOS:
   ```bash
   eas build --profile development --platform ios
   ```
   For Android:
   ```bash
   eas build --profile development --platform android
   ```

4. **Install and Run**:
   Once the build completes, install the resulting app on your simulator or physical device. 
   Then start the bundler:
   ```bash
   npm run dev
   ```
   *Note: Select the custom client when prompted, rather than Expo Go.*
