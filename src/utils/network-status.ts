import * as Network from "expo-network";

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
  return (await isPhoneOffline())
    ? `Your phone is offline, so I couldn't reach ${service}. Connect to the internet and try again.`
    : `Your phone seems to be online, but I couldn't reach ${service}. Please try again. If it keeps happening, try another network, or turn off any VPN or ad blocker.`;
}
