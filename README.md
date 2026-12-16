# Models-as-a-Service, explained

An interactive page on Models-as-a-Service (MaaS) for Open Data Hub and Red Hat OpenShift AI: API keys, token rate limits, RHCL (Authorino and Limitador), the Envoy filter order, Praxis, TLS on every hop, the PostgreSQL schema, tenants, and how it maps to the llm-d Batch Gateway.

Live: https://aneeshkp.github.io/maas-explainer/

Part of the series **llm-d, explained**.

## Build

The page is one file, `index.html`, built from `src/`:

```
python3 src/build.py   # src/*.html, *.css, *.js -> index.html
python3 src/og.py      # og-image.png (needs Pillow and the Inter font)
```

Edit the files in `src/`, not `index.html`.
