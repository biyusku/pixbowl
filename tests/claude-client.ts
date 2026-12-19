import type {
  OAuthClientInformationMixed,
  OAuthClientProvider,
  OAuthDiscoveryState,
  OAuthTokens,
} from "@modelcontextprotocol/client";

/** claude.ai gibi davranan istemci: kendini CIMD ile tanıtır, keşfin tamamını resmî SDK'ya bırakır. */
export class ClaudeLikeProvider implements OAuthClientProvider {
  readonly clientMetadataUrl: string;
  readonly redirectUrl: string;
  readonly clientMetadata;
  authorizationUrl?: URL;
  #client?: OAuthClientInformationMixed;
  #tokens?: OAuthTokens;
  #verifier = "";
  #discovery?: OAuthDiscoveryState;

  constructor(clientMetadataUrl: string, redirectUrl: string) {
    this.clientMetadataUrl = clientMetadataUrl;
    this.redirectUrl = redirectUrl;
    this.clientMetadata = {
      client_name: "Claude",
      redirect_uris: [redirectUrl],
      // SDK, offline_access kapsamını yalnızca istemci yenileme desteklediğini bildirirse ekler.
      grant_types: ["authorization_code", "refresh_token"],
    };
  }

  clientInformation() {
    return this.#client;
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    this.#client = client;
  }
  tokens() {
    return this.#tokens;
  }
  saveTokens(tokens: OAuthTokens) {
    this.#tokens = tokens;
  }
  saveDiscoveryState(state: OAuthDiscoveryState) {
    this.#discovery = state;
  }
  discoveryState() {
    return this.#discovery;
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(verifier: string) {
    this.#verifier = verifier;
  }
  codeVerifier() {
    return this.#verifier;
  }
}
