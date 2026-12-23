import { AppRegistry } from "react-native";
import App from "./src/App";
import { begin } from "./src/engine";

begin();
AppRegistry.registerComponent("QwickAdsTablet", () => App);
