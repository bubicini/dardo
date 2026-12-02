/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/adaptive_perps.json`.
 */
export type AdaptivePerps = {
  "address": "GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM",
  "metadata": {
    "name": "adaptivePerps",
    "version": "0.1.0",
    "spec": "0.1.0"
  },
  "instructions": [
    {
      "name": "incrementProbe",
      "discriminator": [
        24,
        31,
        224,
        196,
        16,
        38,
        52,
        243
      ],
      "accounts": [
        {
          "name": "probe",
          "writable": true
        },
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "probe"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "initializeProbe",
      "discriminator": [
        182,
        94,
        156,
        201,
        68,
        48,
        111,
        224
      ],
      "accounts": [
        {
          "name": "probe",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  111,
                  116,
                  115,
                  116,
                  114,
                  97,
                  112,
                  45,
                  112,
                  114,
                  111,
                  98,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "probe",
      "discriminator": [
        232,
        175,
        197,
        139,
        241,
        255,
        171,
        87
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "overflow",
      "msg": "The probe counter cannot increase further"
    }
  ],
  "types": [
    {
      "name": "probe",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "value",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
