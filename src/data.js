/* data.js: copied or condensed from models-as-a-service d53eb15, praxis-extproc f340e9f, ai-gateway-controller 63e55ac and llm-d-batch-gateway c101edd */
const PIECES=[
 ['Gateway','The cluster\'s Gateway API gateway, <code>maas-default-gateway</code> in <code>openshift-ingress</code> for the default tenant. It is Envoy, run by Istio. Every model, maas-api and the Batch Gateway are routes on it.'],
 ['Authorino','Kuadrant\'s auth service. For each request it checks the API key or token, asks maas-api which subscription applies, decides yes or no, and adds trusted <code>X-MaaS-*</code> headers.'],
 ['Limitador','Kuadrant\'s counter service. It holds one token counter per subscription and user, per window, and says whether the next request fits.'],
 ['maas-api','A Go service, one per tenant. It mints and revokes API keys, answers Authorino\'s two lookups (is this key valid, which subscription applies), and lists models.'],
 ['maas-controller','Turns MaaS resources into Kuadrant policies, routes, EnvoyFilters, Deployments and Secrets, and keeps them in step. It also runs the tenant reconciler.'],
 ['Praxis','A Rust proxy whose filter pipeline runs as an Envoy external processor. It copies the model name to a header before auth and strips credentials after it.'],
 ['llm-d router (EPP)','The endpoint picker from llm-d. It picks the model server pod, using the objective and fairness headers that MaaS sets from the subscription.'],
 ['PostgreSQL','Holds API key hashes and their metadata, in one table, shared by all tenants. You bring the database; MaaS only needs a connection string.'],
 ['Custom resources','<code>AITenant</code>, <code>MaasTenantConfig</code>, <code>MaaSModelRef</code>, <code>MaaSAuthPolicy</code> (who may call a model), <code>MaaSSubscription</code> (token budgets), <code>ExternalModel</code>.']
];
const VERSIONS=[
 ['Kuadrant 1.4.2 or later','Needed so Authorino strips the client\'s Authorization header after checking it. MaaS 0.1 and 0.2 need it, or RHCL 1.3.'],
 ['RHCL 1.4.0','A wasm-shim bug lets requests skip auth without an error. Avoid it.'],
 ['RHCL 1.5.0','Closes requests after about 45 seconds, which cuts long generations. Use 1.5.1 or later.'],
 ['RHOAI 3.6','Kuadrant 1.4.2 or later (but not 1.6.0), or RHCL 1.5.1 or later.'],
 ['RHCL 1.5 or later','Needed to count tokens in a reply the model server compressed anyway.']
];
/* request walkthrough: nodes [x,y,w,h,label,sub,kind] */
const RN={
 client:[10,148,88,58,'Client','','ap'],
 s_pre:[132,146,92,62,'Praxis','pre-auth','sl'],
 s_kd:[236,146,92,62,'Kuadrant','wasm-shim','sl'],
 s_post:[340,146,92,62,'Praxis','post-auth','sl'],
 s_epp:[444,146,92,62,'EPP','ext_proc','sl'],
 s_rt:[548,146,92,62,'Router','','sl'],
 praxpre:[132,16,92,54,'Praxis','pre Deployment','px'],
 authz:[236,16,92,54,'Authorino','','kd'],
 api:[340,16,92,54,'maas-api','tenant','ma'],
 pg:[444,16,92,54,'PostgreSQL','api_keys','pg'],
 lim:[236,284,92,54,'Limitador','counters','kd'],
 praxpost:[340,284,92,54,'Praxis','post Deployment','px'],
 epp:[444,284,92,54,'EPP','llm-d router','ep'],
 model:[690,40,196,58,'Model servers','vLLM','ap'],
 bapi:[690,134,196,58,'Batch API server','/v1/batches','bg'],
 bproc:[690,236,196,58,'Batch processor','one call per line','bg']
};
const RE={
 'client-s_pre':'M98 177 H132','s_pre-s_kd':'M224 177 H236','s_kd-s_post':'M328 177 H340','s_post-s_epp':'M432 177 H444','s_epp-s_rt':'M536 177 H548',
 's_pre-praxpre':'M178 146 V70','s_kd-authz':'M282 146 V70','authz-api':'M328 43 H340','api-pg':'M432 43 H444',
 's_kd-lim':'M282 208 V284','s_post-praxpost':'M386 208 V284','s_epp-epp':'M490 208 V284',
 's_rt-model':'M640 168 C665 168 665 69 690 69','s_rt-bapi':'M640 177 C665 177 665 163 690 163','s_rt-api':'M594 146 C594 110 470 110 432 60',
 'bapi-bproc':'M788 192 V236','bproc-client':'M690 265 C620 340 90 345 54 206'
};
const CURL_INFER=`curl -sS "https://\${HOST}/v1/chat/completions" \\
  -H "Authorization: Bearer sk-oai-8K3xQ2mW9pTz4rLb_Yv7…" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "premium-simulated-simulated-premium",
       "messages": [{"role": "user", "content": "Hello"}],
       "stream": true}'`;
const PRE_CHAIN=`# ConfigMap payload-processing-plugins, key pre-extproc.yaml
filter_chains:
  - name: bbr
    filters:
      - filter: headers              # a client may not set this header itself
        request_remove:
          - X-Gateway-Model-Name
      - filter: json_body            # copy the body's model into the header
        request_extract:
          - pointer: /model
            header: X-Gateway-Model-Name
        on_invalid: continue
      - filter: llmisvc_model_provider_resolver
        header: X-Gateway-Model-Name`;
const AUTHN=`# AuthPolicy maas-gateway-auth (rendered by maas-controller, trimmed)
authentication:
  api-keys:
    when: [{selector: request.headers.authorization,
            operator: matches, value: "^Bearer sk-oai-.*"}]
    plain: {selector: request.headers.authorization}
    priority: 0
  openshift-identities:
    kubernetesTokenReview: {audiences: [<cluster audience>]}
    priority: 2
metadata:
  apiKeyValidation:
    http:
      method: POST
      url: https://maas-api.<infra-ns>.svc.cluster.local:8443/internal/v1/api-keys/validate
      body: {expression: '{"key": auth.identity.replace("Bearer ", "")}'}
    cache: {ttl: 60}`;
const VALIDATE_SQL=`-- maas-api, store_postgres.go GetByHash
SELECT id, username, name, description, user_groups,
       subscription, tenant, status, expires_at, last_used_at, ephemeral
FROM api_keys
WHERE key_hash = $1 AND tenant = $2 AND deleted_at IS NULL
-- $1 = hex(SHA-256(key_id || '\\0' || secret)), $2 = this maas-api's TENANT_NAME`;
const SUBSEL=`# AuthPolicy maas-gateway-auth, continued (trimmed)
metadata:
  subscription-info:
    http:
      method: POST
      url: https://maas-api.<infra-ns>.svc.cluster.local:8443/internal/v1/subscriptions/select
      body: {groups, username, requestedSubscription, requestedModel}
    cache: {ttl: 60}
authorization:
  require-group-membership:
    rego: |
      allow {
        object.get(input.auth.metadata["subscription-info"], "accessAllowed", false) == true
      }
  # also: deny any request that sends its own x-maas-username, x-maas-group,
  # x-maas-subscription, x-maas-organization-id ... headers`;
const RESP_HDRS=`# AuthPolicy maas-gateway-auth, response.success.headers (trimmed)
X-MaaS-Username:          auth.metadata.apiKeyValidation.username
X-MaaS-Group:             groups from the key record
X-MaaS-Subscription:      the subscription picked by maas-api
x-maas-keyname:           the key's name
# llm-d flow-control headers, always set, empty when unknown,
# lowercase so they replace every copy the client sent
x-llm-d-inference-objective:     subscription-info.objective
x-gateway-inference-objective:   subscription-info.objective
x-llm-d-inference-fairness-id:   subscription-info.fairnessId   # the tenant name
x-gateway-inference-fairness-id: subscription-info.fairnessId
x-maas-organization-id:          subscription-info.organizationId`;
const TRLP_SNIP=`apiVersion: kuadrant.io/v1alpha1
kind: TokenRateLimitPolicy          # one per model route, from all subscriptions
spec:
  targetRef: {kind: HTTPRoute, name: <model route>}
  limits:
    tokens-1000-per-1m:
      rates: [{limit: 1000, window: 1m}]
      when:
        - predicate: >-
            (auth.identity.selected_subscription_id == "<16 hex>")
            && !(request.method == "GET" && request.url_path.endsWith("/v1/models"))
      counters:
        - expression: auth.identity.selected_subscription_id
        - expression: auth.identity.userid`;
const POST_CHAIN=`# ConfigMap payload-processing-plugins, key extproc.yaml (trimmed)
filter_chains:
  - name: ipp
    filters:
      - filter: headers
        conditions:                  # skip these paths, strip everywhere else
          - unless: {path_prefix: /maas-api}
          - unless: {path_prefix: /v1/models}
          - unless: {path_prefix: /v1/subscriptions}
          - unless: {path_prefix: /v1/api-keys}
          - unless: {path: /v1/me}
        request_remove:
          - authorization
          - x-api-key
          - x-maas-username
          - x-maas-group
          - x-maas-subscription
          - x-maas-tenant
          # ... 17 more x-maas-* headers
      - filter: request_id
      - filter: stream_usage_inject  # stream_options.include_usage = true`;
const USAGE=`data: {"id":"chatcmpl-…","choices":[],
       "usage":{"prompt_tokens":12,"completion_tokens":188,"total_tokens":200}}

data: [DONE]

# The wasm-shim reads usage.total_tokens and reports 200 to Limitador
# for counter (selected_subscription_id, userid). The client sees nothing extra.`;
const MINT_CURL=`curl -sS -X POST "https://\${HOST}/maas-api/v1/api-keys" \\
  -H "Authorization: Bearer $(oc whoami -t)" \\
  -H "Content-Type: application/json" \\
  -d '{"name": "laptop", "subscription": "premium-simulator-subscription",
       "expiresIn": "30d"}'`;
const MINT_DENY=`# AuthPolicy maas-gateway-auth, authorization (trimmed)
deny-api-key-management:
  # API keys are inference credentials, not management credentials.
  # A request to the key-management paths that carries sk-oai-… is refused here.
openshift-identities:
  kubernetesTokenReview: {audiences: [<cluster audience>]}   # checks the oc token`;
const MINT_RESP=`HTTP/1.1 201 Created
{
  "key": "sk-oai-8K3xQ2mW9pTz4rLb_Yv7…",   <- only time it is shown
  "keyPrefix": "sk-oai-8K3xQ2mW9pTz...",
  "name": "laptop",
  "subscription": "premium-simulator-subscription",
  "expiresAt": "2027-01-15T00:20:25Z"
}
-- stored: id, username, name, key_hash, user_groups, subscription,
--         tenant, expires_at.  Never the key.`;
const BATCH_CURL=`curl -sS "https://\${HOST}/v1/files" -H "Authorization: Bearer sk-oai-…" \\
  -F purpose=batch -F file=@input.jsonl
curl -sS "https://\${HOST}/v1/batches" -H "Authorization: Bearer sk-oai-…" \\
  -H "Content-Type: application/json" \\
  -d '{"input_file_id": "file-…", "endpoint": "/v1/chat/completions",
       "completion_window": "24h"}'`;
const BATCH_RLP=`apiVersion: kuadrant.io/v1
kind: RateLimitPolicy
metadata:
  name: maas-batch-limit-<route>-<8 hex of sha256(tenant namespace)>
  labels: {app.kubernetes.io/component: batch-creation-limit}
spec:
  targetRef: {kind: HTTPRoute, name: <batch route>}
  limits:
    creation-per-user:
      when:
        - predicate: >-
            (request.method == "POST" && (
             request.path == "/v1/batches" || request.path.startsWith("/v1/batches?") ||
             request.path == "/v1/files" || request.path.startsWith("/v1/files?")))
      rates: [{limit: 20, window: 1m}]    # MaasTenantConfig spec.batch.creationRateLimit
      counters: [{expression: auth.identity.userid}]`;
const BATCH_API=`# llm-d-batch-gateway charts/batch-gateway/values.yaml
apiserver:
  config:
    inputHeaders:
      tenant: "X-MaaS-Username"      # the MaaS user becomes the batch tenant
      proxy_token: "X-Gateway-Token"
    allowAnonymousTenant: false      # chart default
    batchAPI:
      passThroughHeaders:
        - Authorization              # kept with the job as tag "pth:Authorization"`;
const BATCH_PROC=`# headers the processor puts on each inference call
Authorization: <the caller's own key, from the job's pth: tag>
x-llm-d-inference-objective: <batch objective, e.g. batch-sheddable>
x-gateway-inference-fairness-id: <job tenant>
x-llm-d-slo-ttft-ms: <time left before the batch deadline>
# then: POST https://<gateway>/v1/chat/completions, the same path as a chat call`;
const BATCH_AGAIN=`# Back through maas-gateway-auth, as for any inference call:
#   key checked, subscription picked, tokens counted against the user.
# Response headers then overwrite the processor's values:
x-llm-d-inference-objective: subscription-info.objective     # not the batch one
x-gateway-inference-fairness-id: subscription-info.fairnessId # the MaaS tenant
# Over budget? Limitador answers 429; the processor backs off and retries the line.`;

const FLOWS={
infer:[
 {t:'The client calls the gateway',on:['client','s_pre'],ln:['client-s_pre'],txt:'<p>Any OpenAI client works. The model can be named in the body (as here) or in the path, using the per-model URL that <code>/v1/models</code> lists. The API key goes in <code>Authorization</code>, or in <code>x-api-key</code> when that option is on.</p>',c:['Request',CURL_INFER]},
 {t:'Praxis copies the model name into a header',on:['s_pre','praxpre'],ln:['s_pre-praxpre'],txt:'<p>Before Kuadrant runs, Envoy sends the headers and the whole body to the pre-auth Praxis over gRPC. Praxis removes any <code>X-Gateway-Model-Name</code> the client sent, then copies the body\'s <code>model</code> into it, so the gateway can route on the body and Authorino can see which model is wanted.</p><p>Bodies are capped at 10 MiB; bigger ones get <code>413</code>. If Praxis is down, the request fails: the filter is set to fail closed.</p>',c:['pre-auth filter chain',PRE_CHAIN]},
 {t:'Authorino checks the key against PostgreSQL',on:['s_kd','authz','api','pg'],ln:['s_kd-authz','authz-api','api-pg'],txt:'<p>The wasm-shim hands the request to Authorino. A header that starts <code>Bearer sk-oai-</code> is treated as an API key; anything else falls through to an OpenShift TokenReview or, if configured, OIDC.</p><p>For a key, Authorino posts it to maas-api, which splits off the key ID, hashes, and looks up the hash for this tenant. The answer is cached in Authorino for 60 seconds.</p>',c:['Authentication and key check',AUTHN],extra:['The lookup in maas-api',VALIDATE_SQL]},
 {t:'maas-api picks the subscription; Authorino decides',on:['s_kd','authz','api'],ln:['s_kd-authz','authz-api'],txt:'<p>Next Authorino asks maas-api which subscription applies, sending the user\'s groups, the model, and the subscription bound to the key. maas-api checks the <code>MaaSAuthPolicy</code> and <code>MaaSSubscription</code> resources and answers with <code>accessAllowed</code>.</p><p>Authorization also refuses any request that brings its own <code>x-maas-*</code> identity headers, so clients cannot pose as someone else.</p>',c:['Subscription lookup and the decision',SUBSEL]},
 {t:'Authorino adds trusted headers',on:['s_kd','authz'],ln:['s_kd-authz'],txt:'<p>On success, Authorino writes the user, groups and subscription into request headers. It also sets the two llm-d flow-control headers from the subscription: the objective (from <code>spec.inferencePriority</code>) and the fairness ID (the MaaS tenant name). Whatever the client put there is replaced.</p>',c:['Headers added on success',RESP_HDRS]},
 {t:'Limitador checks the token budget',on:['s_kd','lim'],ln:['s_kd-lim'],txt:'<p>The same wasm-shim then asks Limitador whether the counter for this subscription and user is still under its limit. If not, the client gets <code>429</code> here and the model never sees the request.</p><p>A gateway-wide <code>gateway-default-deny</code> policy with a limit of 0 catches model paths that have no subscription policy at all.</p>',c:['TokenRateLimitPolicy (one limit shown)',TRLP_SNIP]},
 {t:'Praxis strips credentials and turns on usage',on:['s_post','praxpost'],ln:['s_post-praxpost'],txt:'<p>The post-auth Praxis removes the caller\'s <code>Authorization</code>, <code>x-api-key</code> and every <code>x-maas-*</code> header, so the model server never sees a key. For streamed chat it sets <code>stream_options.include_usage</code>, so the last chunk carries token counts.</p><p>For an <code>ExternalModel</code> (a hosted provider), this chain also picks the provider, translates the API if needed, and injects the provider\'s own credential.</p>',c:['post-auth filter chain',POST_CHAIN]},
 {t:'The llm-d router picks a pod',on:['s_epp','epp'],ln:['s_epp-epp'],txt:'<p>The endpoint picker reads the objective and fairness headers that Authorino set and schedules the request with llm-d flow control: higher priority objectives go first when the pool is busy, and tenants share fairly.</p>',c:['Headers the router sees',RESP_HDRS.split('\n').slice(5).join('\n')]},
 {t:'The reply is counted on the way back',on:['s_rt','model','s_kd','lim'],ln:['s_rt-model','s_kd-lim'],txt:'<p>The model server answers. On the way out, the wasm-shim reads <code>usage.total_tokens</code> from the body and adds it to the Limitador counter. Prompt and completion tokens are not counted apart: it is one total.</p>',c:['End of a streamed reply',USAGE]}
],
mint:[
 {t:'The user asks for a key',on:['client','s_pre'],ln:['client-s_pre'],txt:'<p>Keys are made with an identity token, not with another key. Here the user sends their OpenShift token. The pre-auth Praxis runs on every path but finds no model in this body.</p>',c:['Request',MINT_CURL]},
 {t:'Authorino checks the OpenShift token',on:['s_kd','authz'],ln:['s_kd-authz'],txt:'<p>The token does not start <code>sk-oai-</code>, so the API-key method is skipped and a Kubernetes TokenReview checks it. API keys are refused on the key-management paths, so a stolen key cannot make more keys.</p>',c:['The rules that apply',MINT_DENY]},
 {t:'The route goes straight to maas-api',on:['s_post','s_rt','api'],ln:['s_rt-api'],txt:'<p>maas-api is itself a route on the gateway, <code>/maas-api/*</code>. The post-auth Praxis and the router\'s ext_proc are switched off for that route, so maas-api receives the identity headers Authorino added.</p>',c:['Who called',`X-MaaS-Username: alice
X-MaaS-Group: <the user's groups>
# set by Authorino from the TokenReview; client copies are refused`]},
 {t:'maas-api makes the key and stores only the hash',on:['api','pg'],ln:['api-pg'],txt:'<p>maas-api checks that the user may use the subscription, draws 12 random bytes for the key ID and 32 for the secret, encodes both in base62, and inserts a row with the SHA-256 hash. The expiry is capped by <code>maxExpirationDays</code>.</p>',c:['The insert, in effect',`INSERT INTO api_keys (id, username, name, key_hash, user_groups,
                      subscription, tenant, expires_at)
VALUES ($1, 'alice', 'laptop', '<64 hex>', '{system:authenticated,premium-user}',
        'premium-simulator-subscription', 'models-as-a-service', now() + '30 days')`]},
 {t:'The key comes back once',on:['client','api'],ln:['s_rt-api','client-s_pre'],txt:'<p>The response holds the only copy of the key. Lists and reads later show the prefix, never the key. Lose it and you make a new one.</p>',c:['Response',MINT_RESP]}
],
batch:[
 {t:'The user uploads a file and creates a batch',on:['client','s_pre'],ln:['client-s_pre'],txt:'<p>Same host, same key. <code>/v1/files</code> and <code>/v1/batches</code> are routes on the tenant\'s gateway that point at the Batch Gateway API server.</p>',c:['Requests',BATCH_CURL]},
 {t:'MaaS checks the key and counts the creation',on:['s_kd','authz','api','pg','lim'],ln:['s_kd-authz','authz-api','api-pg','s_kd-lim'],txt:'<p>Since RHOAI 3.7, <code>maas-gateway-auth</code> covers the batch paths: keys, OpenShift tokens and OIDC all work, and <code>X-MaaS-Username</code> is set. There is no model here, so no subscription is picked.</p><p>A separate <code>RateLimitPolicy</code> counts <code>POST /v1/batches</code> and <code>POST /v1/files</code> per user. Listing, polling, downloads and cancel are not counted.</p>',c:['Batch creation limit',BATCH_RLP]},
 {t:'Post-auth Praxis runs on the batch path',on:['s_post','praxpost'],ln:['s_post-praxpost'],txt:'<p>The header filter\'s skip list has <code>/maas-api</code>, <code>/v1/models</code>, <code>/v1/subscriptions</code>, <code>/v1/api-keys</code> and <code>/v1/me</code>, but not the batch paths, and ext_proc is only switched off on the maas-api route. Read literally, Praxis would remove <code>X-MaaS-Username</code> and <code>Authorization</code> before the Batch Gateway sees them. See the open questions below.</p>',c:['Paths the strip skips',POST_CHAIN.split('\n').slice(0,11).join('\n')]},
 {t:'The Batch API server takes the user as its tenant',on:['s_rt','bapi'],ln:['s_rt-bapi'],txt:'<p>The Batch Gateway reads its tenant from <code>X-MaaS-Username</code>. So in the batch tables, <code>tenant_id</code> is the MaaS user name, not the MaaS tenant. It saves the caller\'s <code>Authorization</code> with the job, so the work can run later as that user.</p>',c:['Batch Gateway API server config',BATCH_API]},
 {t:'The processor sends each line back through the gateway',on:['bapi','bproc','client','s_pre'],ln:['bapi-bproc','bproc-client','client-s_pre'],txt:'<p>A processor picks up the job and calls the gateway once per line, with the user\'s saved key and its own flow-control headers that mark the work as low priority batch.</p>',c:['Each line becomes a call',BATCH_PROC]},
 {t:'Every line is checked and counted as the user',on:['s_kd','authz','lim','s_post','s_epp','epp','s_rt','model'],ln:['s_kd-authz','s_kd-lim','s_post-praxpost','s_epp-epp','s_rt-model'],txt:'<p>Each line goes through the whole inference path above. Its tokens come out of the user\'s own subscription budget. On a <code>429</code> the processor backs off, retries that line, and lowers how many it sends at once.</p><p>Authorino also rewrites the objective and fairness headers from the subscription, so the batch priority the processor set is replaced by the user\'s normal one.</p>',c:['What MaaS changes',BATCH_AGAIN]}
]};

const KPATH=[
 ['Parse','Split <code>sk-oai-&lt;id&gt;_&lt;secret&gt;</code> at the first underscore.'],
 ['Hash','<code>SHA-256(id + "\\0" + secret)</code>, as 64 hex characters.'],
 ['Look up','By hash and tenant, skipping soft-deleted rows, on the read replica if there is one.'],
 ['Check','Status active, not past <code>expires_at</code>. Expired rows are marked <code>expired</code> on the spot.'],
 ['Answer','User, groups, key name and the bound subscription go back to Authorino, cached for 60 seconds.']
];
const KEYGEN=`// maas-api internal/api_keys/keygen.go (trimmed)
const (
    KeyPrefix      = "sk-oai-"
    KeyIDSeparator = "_"
    keyIDBytes     = 12   // 96 bits, about 16 base62 chars
    entropyBytes   = 32   // 256 bits, about 43 base62 chars
)
func GenerateAPIKey() (plaintext, hash, prefix string, err error) {
    keyID  := encodeBase62(random(keyIDBytes))
    secret := encodeBase62(random(entropyBytes))
    plaintext = KeyPrefix + keyID + KeyIDSeparator + secret
    hash      = hashWithSalt(keyID, secret)
    prefix    = KeyPrefix + keyID[:12] + "..."
    return
}
func hashWithSalt(keyID, secret string) string {
    h := sha256.Sum256([]byte(keyID + "\\x00" + secret))
    return hex.EncodeToString(h[:])
}`;

const TLS=[
 ['Client to Gateway','HTTPS. The gateway ends TLS with its own certificate.','The gateway proves itself to the client. The client proves itself with a key or token, not a certificate.'],
 ['Gateway to Authorino','gRPC over TLS on port 50051. Authorino\'s listener uses <code>authorino-server-cert</code>, made by the service CA. maas-controller warns if it is missing.','Authorino proves itself to the wasm-shim. Nothing proves the gateway to Authorino.'],
 ['Authorino to maas-api','HTTPS on 8443. Authorino trusts the service CA through <code>SSL_CERT_FILE</code>.','maas-api proves itself. Authorino sends no client certificate.'],
 ['Gateway to maas-api','HTTPS on 8443 through an Istio <code>DestinationRule</code>, until <code>BackendTLSPolicy</code> is supported. Serving cert <code>maas-api-serving-cert</code>, TLS 1.2 or newer.','maas-api proves itself.'],
 ['Gateway to Praxis','gRPC over TLS (HTTP/2), <code>DestinationRule</code> mode <code>SIMPLE</code>. The gateway checks the certificate\'s name.','Praxis proves itself. No client certificate.'],
 ['Gateway to model servers','HTTPS when the <code>LLMInferenceService</code> has TLS on: KServe starts vLLM with <code>--ssl-certfile</code> from the service CA.','The model server proves itself.'],
 ['Gateway to an ExternalModel','TLS origination, <code>DestinationRule</code> mode <code>SIMPLE</code>. The annotation <code>maas.opendatahub.io/tls: "false"</code> turns it off.','The provider proves itself. Praxis injects the provider\'s API key.'],
 ['maas-api to PostgreSQL','The connection string\'s <code>sslmode</code>. The docs show <code>require</code>: encrypted, server not verified.','Nothing is verified unless you use <code>verify-full</code>.'],
 ['Gateway to Limitador','Kuadrant\'s own wiring. MaaS does not configure it.','Not set by MaaS.']
];
const MTLS=[
 ['Authorino X.509 client auth','Authorino can authenticate callers by client certificate. MaaS uses keys and tokens instead.'],
 ['Praxis client certificates','praxis-extproc can require client certificates with <code>tls.ca_cert_path</code>. The MaaS config leaves it unset.'],
 ['Istio mutual TLS','A <code>DestinationRule</code> with <code>ISTIO_MUTUAL</code> would give sidecar-to-sidecar mTLS. MaaS uses <code>SIMPLE</code>.'],
 ['SPIFFE peer checks','Praxis has a <code>peer_identity_trust</code> filter that checks a SPIFFE ID on an mTLS peer. Not in the MaaS chains.']
];

const MIGS=[
 ['0001','Create the table',`CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    key_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    user_groups TEXT[] NOT NULL,  -- groups at creation time, never updated
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ,
    CONSTRAINT api_keys_status_check CHECK (status IN ('active', 'revoked', 'expired'))
);
CREATE INDEX IF NOT EXISTS idx_api_keys_username_created ON api_keys(username, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_api_keys_key_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_api_keys_last_used ON api_keys(last_used_at)
    WHERE last_used_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_api_keys_user_groups ON api_keys USING GIN (user_groups);`],
 ['0002','Ephemeral keys',`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS ephemeral BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_api_keys_ephemeral_expired
ON api_keys(status, expires_at)
WHERE ephemeral = TRUE;`],
 ['0003','Bind a subscription',`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS subscription TEXT NOT NULL;`],
 ['0004','Add tenants',`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS tenant TEXT NOT NULL DEFAULT 'models-as-a-service';
CREATE INDEX IF NOT EXISTS idx_api_keys_tenant_username_created
    ON api_keys(tenant, username, created_at DESC);`],
 ['0005','Unique per tenant',`DROP INDEX IF EXISTS idx_api_keys_key_hash;
CREATE UNIQUE INDEX IF NOT EXISTS idx_api_keys_key_hash_tenant
    ON api_keys(key_hash, tenant);`],
 ['0006','Labels',`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS labels JSONB DEFAULT NULL;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'api_keys_labels_is_object'
    ) THEN
        ALTER TABLE api_keys ADD CONSTRAINT api_keys_labels_is_object
            CHECK (labels IS NULL OR jsonb_typeof(labels) = 'object');
    END IF;
END
$$;
-- run separately by maas-api, outside a transaction:
-- CREATE INDEX CONCURRENTLY idx_api_keys_labels_gin ON api_keys USING GIN (labels jsonb_path_ops);`],
 ['0007','Soft delete',`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_api_keys_deleted_at
    ON api_keys(deleted_at)
    WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_api_keys_tenant_subscription_active
    ON api_keys(tenant, subscription)
    WHERE deleted_at IS NULL;`]
];
const PG_FULL=`-- api_keys after migration 0007 (assembled from the migrations)
CREATE TABLE api_keys (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL,
    name          TEXT NOT NULL,
    description   TEXT,
    key_hash      TEXT NOT NULL,          -- hex SHA-256, never the key
    status        TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active','revoked','expired')),
    user_groups   TEXT[] NOT NULL,        -- groups when the key was made
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at    TIMESTAMPTZ,
    last_used_at  TIMESTAMPTZ,            -- written at most once per debounce window
    ephemeral     BOOLEAN NOT NULL DEFAULT FALSE,
    subscription  TEXT NOT NULL,          -- MaaSSubscription bound at mint
    tenant        TEXT NOT NULL DEFAULT 'models-as-a-service',
    labels        JSONB DEFAULT NULL
                  CHECK (labels IS NULL OR jsonb_typeof(labels) = 'object'),
    deleted_at    TIMESTAMPTZ             -- soft delete
);`;
const IDX=[
 ['idx_api_keys_key_hash_tenant','UNIQUE (key_hash, tenant)','Every key check. Replaced the global unique hash index in 0005.'],
 ['idx_api_keys_tenant_username_created','(tenant, username, created_at DESC)','Listing a user\'s keys, newest first.'],
 ['idx_api_keys_username_created','(username, created_at DESC)','The same list before tenants existed. Still created.'],
 ['idx_api_keys_user_groups','GIN (user_groups)','Finding keys by group, for example when an admin revokes a group.'],
 ['idx_api_keys_labels_gin','GIN (labels jsonb_path_ops)','Filtering keys by label. Built CONCURRENTLY so it does not lock the table.'],
 ['idx_api_keys_tenant_subscription_active','(tenant, subscription) WHERE deleted_at IS NULL','Revoking every live key of a subscription.'],
 ['idx_api_keys_ephemeral_expired','(status, expires_at) WHERE ephemeral','Cleaning up short-lived keys.'],
 ['idx_api_keys_deleted_at','(deleted_at) WHERE deleted_at IS NOT NULL','Dropping soft-deleted rows after the retention period.'],
 ['idx_api_keys_last_used','(last_used_at) WHERE last_used_at IS NOT NULL','Finding keys that have not been used for a while.']
];

const TENANT_TAB=[
 ['Gateway','Yes. A Gateway cannot be shared by two tenants.',''],
 ['maas-api','<code>maas-api-&lt;tenant&gt;</code> in the infrastructure namespace (<code>odh-ai-gateway-infra</code> or <code>redhat-ai-gateway-infra</code>), with <code>TENANT_NAME</code> set.',''],
 ['Praxis','<code>payload-processing-&lt;tenant&gt;</code>, pre-auth and post-auth.',''],
 ['AuthPolicy','<code>&lt;tenant&gt;-maas-auth</code> on the tenant Gateway (<code>maas-gateway-auth</code> for the default tenant).',''],
 ['Identity provider','Optional OIDC issuer per tenant, set on the AITenant.','OpenShift TokenReview, when no OIDC is set.'],
 ['Settings','<code>MaasTenantConfig default-tenant</code> in <code>ai-tenant-&lt;name&gt;</code>: key expiry, telemetry, API translation, batch limits.',''],
 ['PostgreSQL','Rows carry a <code>tenant</code> value.','One database and one <code>api_keys</code> table.'],
 ['Model servers','Fairness ID = tenant name, so llm-d shares capacity fairly between tenants.','The same llm-d pools can serve several tenants.'],
 ['Kuadrant','','One Authorino and one Limitador for the cluster.']
];
const AITENANT=`apiVersion: maas.opendatahub.io/v1alpha1
kind: AITenant
metadata:
  name: research
  namespace: ai-tenants        # every AITenant lives here
spec:
  gateway:
    name: research             # its own Gateway
  oidc:                        # optional: its own identity provider
    issuerUrl: "https://keycloak.example.com/realms/research"
    clientId: research-maas
    ttl: 300
# the controller then makes:
#   Namespace ai-tenant-research, MaasTenantConfig default-tenant,
#   Deployment maas-api-research, AuthPolicy research-maas-auth, two Roles`;
const TENANTCFG=`apiVersion: maas.opendatahub.io/v1alpha1
kind: MaasTenantConfig
metadata:
  name: default-tenant           # always this name
  namespace: ai-tenant-research  # models-as-a-service for the default tenant
spec:
  apiKeys:
    maxExpirationDays: 90
    deletionRetentionDays: 90
  telemetry:
    enabled: true
  batch:
    creationRateLimit:           # default 20 per 1m
      limit: 20
      window: 1m                 # ^[1-9]\\d{0,3}(s|m|h)$`;
const SUBSCRIPTION=`apiVersion: maas.opendatahub.io/v1alpha1
kind: MaaSSubscription
metadata:
  name: premium-simulator-subscription
  namespace: models-as-a-service
spec:
  owner:
    groups:
      - name: premium-user
  modelRefs:
    - name: premium-simulated-simulated-premium
      namespace: llm
      tokenRateLimits:
        - limit: 1000
          window: 1m
  priority: 20            # which subscription wins when a user has several
  inferencePriority: 10   # optional: llm-d scheduling priority for these requests`;

const FCHAIN=[
 ['compressor','response side: gzip for clients that asked'],
 ['ext_proc ipp-pre (Praxis pre-auth)','model name to header; fail closed'],
 ['Kuadrant wasm-shim','Authorino, then Limitador; tokens counted on the reply'],
 ['header_to_metadata','identity headers into Envoy metadata'],
 ['ext_proc ipp (Praxis post-auth)','strip credentials, request ID, usage on, external models'],
 ['ext_proc EPP (llm-d router)','pick the pod'],
 ['decompressor','response side: decode before counting'],
 ['router','send to the model server']
];
const PXCARDS=[
 ['Pre-auth: body-based routing','Headers and the whole body, buffered. Copies <code>/model</code> into <code>X-Gateway-Model-Name</code> and maps publisher model IDs to KServe short names. Runs before auth so Authorino knows the model.'],
 ['Post-auth: clean up','Removes credentials and <code>x-maas-*</code> headers on every path except the MaaS API ones, adds a request ID, turns on streamed usage, and translates Anthropic <code>/v1/messages</code> when API translation is on.'],
 ['External models','A separate <code>post-auth</code> chain picks the provider (<code>intelligent_route</code>), translates the request, and swaps in the provider\'s key (<code>credential_inject</code>).']
];
const PX_ENVOY=`# EnvoyFilter payload-processing (trimmed), priority 10
- name: envoy.filters.http.ext_proc.ipp-pre
  INSERT_BEFORE: <Kuadrant wasm>
  processing_mode: {request_header_mode: SEND, request_body_mode: BUFFERED}
  failure_mode_allow: false
- name: envoy.filters.http.ext_proc.ipp
  INSERT_AFTER: <Kuadrant wasm>
  processing_mode: {request_header_mode: SEND, request_body_mode: BUFFERED,
                    response_header_mode: SEND, response_body_mode: STREAMED}
# from the file's own comment: "ipp-pre -> auth -> ipp -> EPP -> router"
# per-route off: maas-api-route rules 0-3 (/v1/models, /v1/subscriptions,
#                /v1/api-keys, /maas-api/*)`;
const PX_SERVER=`# both keys share this server block
server:
  grpc_address: "0.0.0.0:9004"
  health_address: "0.0.0.0:50052"
  metrics_address: "0.0.0.0:9090"
  max_body_bytes: 10485760       # 10 MiB, then 413
  metrics_auth: {enabled: true}  # TokenReview + SubjectAccessReview
  tls:
    mode: provided               # service CA cert; no client cert asked
    cert_path: /etc/tls/private/tls.crt
    key_path: /etc/tls/private/tls.key`;
const PX_IPP=`# Go back to the Go payload processor for one tenant
metadata:
  annotations:
    maas.opendatahub.io/payload-processing-type: ipp
# The controller starts the new one, marks it ready,
# drains the old one for 2 minutes, and falls back after 5 if it never gets ready.`;

const MAP=[
 ['Tenant (<code>tenant_id</code> on every batch table)','User name from the key or token','<code>X-MaaS-Username</code>, set by Authorino. One MaaS user is one batch tenant; the MaaS tenant is not passed.'],
 ['Proxy token (<code>X-Gateway-Token</code>)','Not set by MaaS','Behind MaaS the API server needs <code>allowAnonymousTenant: true</code> (what the ODH operator renders when unset) or another proxy that adds the token.'],
 ['Who may create batches','A valid key or token for the tenant','No model is named on create, so no subscription is picked then. Each line\'s model and budget are checked when the line runs.'],
 ['Create rate','<code>spec.batch.creationRateLimit</code>, 20 per minute','Per user, per tenant gateway. Polling and downloads are free.'],
 ['Running the lines','<code>passThroughHeaders: [Authorization]</code>','The processor replays the user\'s key, so each line is a normal MaaS inference call.'],
 ['Token budget','The user\'s <code>MaaSSubscription</code>','Every line\'s tokens come out of it. On <code>429</code> the processor backs off and retries.'],
 ['Priority for batch work','<code>spec.inferencePriority</code>','Authorino overwrites the objective header, so the subscription\'s priority wins over the batch one.'],
 ['Fairness ID','MaaS tenant name','Also overwritten: the job tenant the processor sends is replaced by the MaaS tenant.']
];
const BCARDS=[
 ['Upgrading to 3.7','Delete the old <code>batch-auth</code> AuthPolicy and <code>batch-ratelimit</code> RateLimitPolicy from 3.6. <code>maas-gateway-auth</code> now covers the batch paths.'],
 ['One route, two tenants','If one batch route is attached to two tenants\' gateways with different limits, Kuadrant enforces one, and the tenant reports <code>BatchCreationLimitNotApplied</code>.'],
 ['Keys must outlive the job','The saved key is replayed for every line. A key that expires or is revoked mid-job, or a short-lived OpenShift token, makes the remaining lines fail with <code>401</code>.']
];
const OPEN=[
 ['Does the Batch Gateway get the user at all?','The post-auth Praxis strips <code>x-maas-username</code> and <code>authorization</code> on every path not in its skip list, and <code>/v1/batches</code> and <code>/v1/files</code> are not in it. Read literally, the API server would see no tenant (falling back to <code>default</code> with anonymous tenants allowed) and save no key to replay. The 3.7 upgrade notes say batch works, so something not visible in the source may cover it. Test with two users and compare the <code>tenant_id</code> stored.'],
 ['Batch work loses its low priority','The processor marks lines with a sheddable batch objective. MaaS replaces that header with the subscription\'s objective on every request, and nothing exempts batch. Batch lines would then compete with chat at the user\'s normal priority. A batch-only subscription with a negative <code>inferencePriority</code> may be the way to keep them low.'],
 ['No proxy token','MaaS does not add <code>X-Gateway-Token</code>, so the API server must accept anonymous tenants, which also turns off the proxy token check. Only a NetworkPolicy then stops callers reaching the API server around the gateway.'],
 ['User names can collide','Batch data is keyed by user name only. If one batch route serves two tenants with different identity providers, the same name in both would share batch data. Separate batch routes per tenant avoid this.']
];
const SOURCES=[
 ['Models-as-a-Service','<a href="https://github.com/opendatahub-io/models-as-a-service">opendatahub-io/models-as-a-service</a> main at d53eb15 (15 December 2026): <code>maas-controller</code> (maasauthpolicy_controller.go, tenant_batch_creation_limit.go), <code>maas-api</code> (keygen.go, store_postgres.go, db/schema), docs on TLS, quotas, caching, tenants and the 3.7 upgrade.'],
 ['Praxis','<a href="https://github.com/praxis-proxy/praxis">praxis-proxy/praxis</a> a72b61b, <a href="https://github.com/praxis-proxy/ai">praxis-proxy/ai</a> 8c63bd4, <a href="https://github.com/opendatahub-io/praxis-extproc">opendatahub-io/praxis-extproc</a> f340e9f: architecture docs, filter reference, ext_proc server and the ConfigMap.'],
 ['AI Gateway','<a href="https://github.com/opendatahub-io/ai-gateway-controller">ai-gateway-controller</a> 63e55ac (EnvoyFilter, Praxis manifests), <a href="https://github.com/opendatahub-io/ai-gateway-operator">ai-gateway-operator</a> 8b75ea7, <a href="https://github.com/opendatahub-io/ai-gateway-payload-processing">ai-gateway-payload-processing</a> 804c4a7.'],
 ['llm-d Batch Gateway','<a href="https://github.com/llm-d/llm-d-batch-gateway">llm-d/llm-d-batch-gateway</a> c101edd (values.yaml, batch_handler.go, processor headers), <a href="https://github.com/opendatahub-io/llm-d-batch-gateway-operator">llm-d-batch-gateway-operator</a> 068034d, <a href="https://github.com/llm-d/llm-d-async">llm-d-async</a> d22573b.'],
 ['KServe','<a href="https://github.com/opendatahub-io/kserve">opendatahub-io/kserve</a> 04f6fb5: <code>config/llmisvcconfig</code>, vLLM TLS flags.'],
 ['Kuadrant','<a href="https://docs.kuadrant.io/">Kuadrant docs</a>: AuthPolicy, RateLimitPolicy, TokenRateLimitPolicy, Authorino and Limitador.']
];
