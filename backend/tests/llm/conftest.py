import os

# Keep LiteLLM from fetching its model cost map over the network when a test imports it.
os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
