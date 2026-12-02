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
      "name": "initializeConfig",
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "upgradeAuthority",
          "writable": true,
          "signer": true
        },
        {
          "name": "program",
          "address": "GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "admin",
          "type": "pubkey"
        },
        {
          "name": "riskAuthority",
          "type": "pubkey"
        },
        {
          "name": "maxLeverage",
          "type": "u8"
        }
      ]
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
    },
    {
      "name": "proposeMarket",
      "discriminator": [
        39,
        201,
        255,
        2,
        194,
        181,
        58,
        105
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "arg",
                "path": "baseMint"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  155,
                  136,
                  87,
                  254,
                  171,
                  129,
                  132,
                  251,
                  104,
                  127,
                  99,
                  70,
                  24,
                  192,
                  53,
                  218,
                  196,
                  57,
                  220,
                  26,
                  235,
                  59,
                  85,
                  152,
                  160,
                  240,
                  0,
                  0,
                  0,
                  0,
                  1
                ]
              },
              {
                "kind": "arg",
                "path": "version"
              }
            ]
          }
        },
        {
          "name": "proposer",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "baseMint",
          "type": "pubkey"
        },
        {
          "name": "version",
          "type": "u16"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "globalConfig",
      "discriminator": [
        149,
        8,
        156,
        202,
        160,
        252,
        176,
        217
      ]
    },
    {
      "name": "market",
      "discriminator": [
        219,
        190,
        213,
        55,
        0,
        227,
        198,
        154
      ]
    },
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
  "events": [
    {
      "name": "marketProposed",
      "discriminator": [
        241,
        200,
        151,
        120,
        229,
        7,
        131,
        124
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidAuthorities",
      "msg": "The configured roles must be distinct, nonzero keys"
    },
    {
      "code": 6001,
      "name": "invalidLeverage",
      "msg": "The global leverage cap must be between 1 and 100"
    },
    {
      "code": 6002,
      "name": "invalidMarketIdentity",
      "msg": "Invalid base mint or unsupported market version"
    },
    {
      "code": 6003,
      "name": "wrongProgramData",
      "msg": "The program data account does not belong to this program"
    },
    {
      "code": 6004,
      "name": "wrongUpgradeAuthority",
      "msg": "Only the program upgrade authority can initialize configuration"
    }
  ],
  "types": [
    {
      "name": "globalConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "riskAuthority",
            "type": "pubkey"
          },
          {
            "name": "maxLeverage",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "market",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "config",
            "type": "pubkey"
          },
          {
            "name": "baseMint",
            "type": "pubkey"
          },
          {
            "name": "proposer",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "marketProposed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "baseMint",
            "type": "pubkey"
          },
          {
            "name": "proposer",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          }
        ]
      }
    },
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
