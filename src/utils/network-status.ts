import * as Network from "expo-network";
import { connectionMessage } from "@/utils/connection-message";

/**
 * True only when the phone has no network. `isConnected` alone isn't enough: on Android, expo-network also
 * makes it false, with the type UNKNOWN, for connections it doesn't recognise (such as USB tethering) and
 * when its own check fails.
 */
export function isOfflineState(state: Network.NetworkState): boolean {
  return state.isConnected === false && state.type !== Network.NetworkStateType.UNKNOWN;
}

/**
 * Whether the phone has no network. If that can't be checked, it counts as online. A request failing
 * doesn't mean the phone is offline: the service, its address or a VPN can be the problem.
 */
export async function isPhoneOffline(): Promise<boolean> {
  try {
    return isOfflineState(await Network.getNetworkStateAsync());
  } catch {
    return false;
  }
}

/** What to tell the user when a request couldn't reach `service` ("the weather service"). */
export async function connectionProblemMessage(service: string): Promise<string> {
  return connectionMessage(await isPhoneOffline(), service);
}
