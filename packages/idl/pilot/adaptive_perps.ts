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
      "name": "activateMarket",
      "discriminator": [
        10,
        26,
        197,
        116,
        113,
        99,
        72,
        89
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
          },
          "relations": [
            "book"
          ]
        },
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "feed"
        },
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "authorizeSession",
      "discriminator": [
        187,
        218,
        251,
        161,
        99,
        40,
        34,
        34
      ],
      "accounts": [
        {
          "name": "userMargin",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "user_margin.market",
                "account": "userMargin"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          },
          "relations": [
            "session"
          ]
        },
        {
          "name": "session",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  115,
                  115,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "userMargin"
              }
            ]
          }
        },
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "userMargin"
          ]
        }
      ],
      "args": [
        {
          "name": "expectedGeneration",
          "type": "u64"
        },
        {
          "name": "delegate",
          "type": "pubkey"
        },
        {
          "name": "limits",
          "type": {
            "defined": {
              "name": "sessionLimits"
            }
          }
        }
      ]
    },
    {
      "name": "closeDelegated",
      "discriminator": [
        20,
        181,
        28,
        190,
        22,
        17,
        69,
        45
      ],
      "accounts": [
        {
          "name": "trade",
          "accounts": [
            {
              "name": "book",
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
                      116,
                      45,
                      98,
                      111,
                      111,
                      107
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "feed"
            },
            {
              "name": "userMargin",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      117,
                      115,
                      101,
                      114,
                      45,
                      109,
                      97,
                      114,
                      103,
                      105,
                      110
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  },
                  {
                    "kind": "account",
                    "path": "owner"
                  }
                ]
              },
              "relations": [
                "position"
              ]
            },
            {
              "name": "position",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      112,
                      111,
                      115,
                      105,
                      116,
                      105,
                      111,
                      110
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "userMargin"
                  },
                  {
                    "kind": "arg",
                    "path": "nonce"
                  }
                ]
              }
            },
            {
              "name": "lpVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      108,
                      112,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "marginVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      109,
                      97,
                      114,
                      103,
                      105,
                      110,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "feeVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      102,
                      101,
                      101,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "owner",
              "writable": true,
              "relations": [
                "userMargin"
              ]
            },
            {
              "name": "actor",
              "writable": true,
              "signer": true
            }
          ]
        },
        {
          "name": "session",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  115,
                  115,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "trade.user_margin",
                "account": "finishPosition"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "nonce",
          "type": "u64"
        },
        {
          "name": "intent",
          "type": {
            "defined": {
              "name": "closeIntent"
            }
          }
        },
        {
          "name": "generation",
          "type": "u64"
        }
      ]
    },
    {
      "name": "closePosition",
      "discriminator": [
        123,
        134,
        81,
        0,
        49,
        68,
        98,
        98
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "feed"
        },
        {
          "name": "userMargin",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "userMargin"
              },
              {
                "kind": "arg",
                "path": "nonce"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "marginVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  103,
                  105,
                  110,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "feeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  101,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "relations": [
            "userMargin"
          ]
        },
        {
          "name": "actor",
          "writable": true,
          "signer": true
        }
      ],
      "args": [
        {
          "name": "nonce",
          "type": "u64"
        },
        {
          "name": "intent",
          "type": {
            "defined": {
              "name": "closeIntent"
            }
          }
        }
      ]
    },
    {
      "name": "depositLp",
      "discriminator": [
        83,
        107,
        16,
        26,
        26,
        20,
        130,
        56
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "lpPosition",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "lpPosition"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "minShares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "depositMargin",
      "discriminator": [
        240,
        96,
        57,
        37,
        173,
        174,
        158,
        219
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "userMargin",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "marginVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  103,
                  105,
                  110,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "userMargin"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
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
      "name": "initializeLiveMarket",
      "discriminator": [
        229,
        107,
        86,
        30,
        166,
        55,
        34,
        123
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
          },
          "relations": [
            "market"
          ]
        },
        {
          "name": "market"
        },
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "marginVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  103,
                  105,
                  110,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "feeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  101,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "source",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  111,
                  117,
                  114,
                  99,
                  101,
                  45,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "feed",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  105,
                  99,
                  101,
                  45,
                  102,
                  101,
                  101,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "riskAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "maxLeverage",
          "type": "u8"
        },
        {
          "name": "pool",
          "type": "pubkey"
        },
        {
          "name": "sourceProgram",
          "type": "pubkey"
        },
        {
          "name": "publisher",
          "type": "pubkey"
        },
        {
          "name": "createdAt",
          "type": "i64"
        },
        {
          "name": "network",
          "type": {
            "defined": {
              "name": "sourceNetwork"
            }
          }
        }
      ]
    },
    {
      "name": "initializeLpPosition",
      "discriminator": [
        251,
        171,
        242,
        22,
        206,
        134,
        164,
        154
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "lpPosition",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "owner",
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
      "name": "initializeMarketVaults",
      "discriminator": [
        79,
        116,
        4,
        9,
        242,
        212,
        26,
        84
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
          },
          "relations": [
            "market"
          ]
        },
        {
          "name": "market"
        },
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "marginVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  103,
                  105,
                  110,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "feeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  101,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "feed",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  120,
                  116,
                  117,
                  114,
                  101,
                  45,
                  102,
                  101,
                  101,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "maxLeverage",
          "type": "u8"
        },
        {
          "name": "oracle",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "initializePilotEnvelope",
      "discriminator": [
        222,
        8,
        64,
        78,
        49,
        231,
        114,
        193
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
          "name": "envelope",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  105,
                  108,
                  111,
                  116,
                  45,
                  103,
                  108,
                  111,
                  98,
                  97,
                  108,
                  45,
                  118,
                  49
                ]
              }
            ]
          }
        },
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "riskAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "cap",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initializePilotMarket",
      "discriminator": [
        40,
        1,
        74,
        173,
        193,
        254,
        119,
        27
      ],
      "accounts": [
        {
          "name": "venue",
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
              },
              "relations": [
                "market"
              ]
            },
            {
              "name": "market"
            },
            {
              "name": "book",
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
                      116,
                      45,
                      98,
                      111,
                      111,
                      107
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "market"
                  }
                ]
              }
            },
            {
              "name": "lpVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      108,
                      112,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "market"
                  }
                ]
              }
            },
            {
              "name": "marginVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      109,
                      97,
                      114,
                      103,
                      105,
                      110,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "market"
                  }
                ]
              }
            },
            {
              "name": "feeVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      102,
                      101,
                      101,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "market"
                  }
                ]
              }
            },
            {
              "name": "source",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      115,
                      111,
                      117,
                      114,
                      99,
                      101,
                      45,
                      99,
                      111,
                      110,
                      102,
                      105,
                      103
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "market"
                  }
                ]
              }
            },
            {
              "name": "feed",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      112,
                      114,
                      105,
                      99,
                      101,
                      45,
                      102,
                      101,
                      101,
                      100
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "market"
                  }
                ]
              }
            },
            {
              "name": "admin",
              "writable": true,
              "signer": true,
              "relations": [
                "config"
              ]
            },
            {
              "name": "riskAuthority",
              "signer": true,
              "relations": [
                "config"
              ]
            },
            {
              "name": "systemProgram",
              "address": "11111111111111111111111111111111"
            }
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "envelope",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  105,
                  108,
                  111,
                  116,
                  45,
                  103,
                  108,
                  111,
                  98,
                  97,
                  108,
                  45,
                  118,
                  49
                ]
              }
            ]
          }
        },
        {
          "name": "budget",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  105,
                  108,
                  111,
                  116,
                  45,
                  98,
                  117,
                  100,
                  103,
                  101,
                  116,
                  45,
                  118,
                  49
                ]
              },
              {
                "kind": "account",
                "path": "venue.market",
                "account": "initializeLiveMarket"
              }
            ]
          }
        },
        {
          "name": "sponsorPosition",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "venue.market",
                "account": "initializeLiveMarket"
              },
              {
                "kind": "account",
                "path": "venue.admin",
                "account": "initializeLiveMarket"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "cap",
          "type": "u64"
        },
        {
          "name": "initialCapital",
          "type": "u64"
        },
        {
          "name": "publisher",
          "type": "pubkey"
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
      "name": "initializeSession",
      "discriminator": [
        69,
        130,
        92,
        236,
        107,
        231,
        159,
        129
      ],
      "accounts": [
        {
          "name": "userMargin",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "user_margin.market",
                "account": "userMargin"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "session",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  115,
                  115,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "userMargin"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "userMargin"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initializeUserMargin",
      "discriminator": [
        240,
        20,
        11,
        140,
        79,
        18,
        105,
        149
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "userMargin",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "owner",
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
      "name": "openDelegated",
      "discriminator": [
        120,
        48,
        151,
        51,
        149,
        178,
        106,
        242
      ],
      "accounts": [
        {
          "name": "trade",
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
              },
              "relations": [
                "book"
              ]
            },
            {
              "name": "book",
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
                      116,
                      45,
                      98,
                      111,
                      111,
                      107
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "feed"
            },
            {
              "name": "userMargin",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      117,
                      115,
                      101,
                      114,
                      45,
                      109,
                      97,
                      114,
                      103,
                      105,
                      110
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  },
                  {
                    "kind": "account",
                    "path": "owner"
                  }
                ]
              }
            },
            {
              "name": "position",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      112,
                      111,
                      115,
                      105,
                      116,
                      105,
                      111,
                      110
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "userMargin"
                  },
                  {
                    "kind": "arg",
                    "path": "intent.nonce"
                  }
                ]
              }
            },
            {
              "name": "lpVault",
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      108,
                      112,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "marginVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      109,
                      97,
                      114,
                      103,
                      105,
                      110,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "feeVault",
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      102,
                      101,
                      101,
                      45,
                      118,
                      97,
                      117,
                      108,
                      116
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "book.market",
                    "account": "marketBook"
                  }
                ]
              }
            },
            {
              "name": "owner",
              "relations": [
                "userMargin"
              ]
            },
            {
              "name": "rentPayer",
              "writable": true,
              "signer": true
            },
            {
              "name": "systemProgram",
              "address": "11111111111111111111111111111111"
            }
          ]
        },
        {
          "name": "session",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  115,
                  115,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "trade.user_margin",
                "account": "openPosition"
              }
            ]
          }
        },
        {
          "name": "actor",
          "signer": true
        }
      ],
      "args": [
        {
          "name": "side",
          "type": {
            "defined": {
              "name": "tradeSide"
            }
          }
        },
        {
          "name": "margin",
          "type": "u64"
        },
        {
          "name": "leverage",
          "type": "u8"
        },
        {
          "name": "intent",
          "type": {
            "defined": {
              "name": "openIntent"
            }
          }
        },
        {
          "name": "generation",
          "type": "u64"
        }
      ]
    },
    {
      "name": "openPosition",
      "discriminator": [
        135,
        128,
        47,
        77,
        15,
        152,
        240,
        49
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
          },
          "relations": [
            "book"
          ]
        },
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "feed"
        },
        {
          "name": "userMargin",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "userMargin"
              },
              {
                "kind": "arg",
                "path": "intent.nonce"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "marginVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  103,
                  105,
                  110,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "feeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  101,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "owner",
          "relations": [
            "userMargin"
          ]
        },
        {
          "name": "rentPayer",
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
          "name": "side",
          "type": {
            "defined": {
              "name": "tradeSide"
            }
          }
        },
        {
          "name": "margin",
          "type": "u64"
        },
        {
          "name": "leverage",
          "type": "u8"
        },
        {
          "name": "intent",
          "type": {
            "defined": {
              "name": "openIntent"
            }
          }
        }
      ]
    },
    {
      "name": "pauseMarket",
      "discriminator": [
        216,
        238,
        4,
        164,
        65,
        11,
        162,
        91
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
          },
          "relations": [
            "book"
          ]
        },
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "authority",
          "signer": true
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
    },
    {
      "name": "publishFixturePrice",
      "discriminator": [
        118,
        50,
        41,
        158,
        95,
        33,
        218,
        178
      ],
      "accounts": [
        {
          "name": "feed",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  120,
                  116,
                  117,
                  114,
                  101,
                  45,
                  102,
                  101,
                  101,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "feed.market",
                "account": "fixtureFeed"
              }
            ]
          }
        },
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "feed"
          ]
        }
      ],
      "args": [
        {
          "name": "sequence",
          "type": "u64"
        },
        {
          "name": "mark",
          "type": "u128"
        }
      ]
    },
    {
      "name": "revokeSession",
      "discriminator": [
        86,
        92,
        198,
        120,
        144,
        2,
        7,
        194
      ],
      "accounts": [
        {
          "name": "userMargin",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "user_margin.market",
                "account": "userMargin"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          },
          "relations": [
            "session"
          ]
        },
        {
          "name": "session",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  115,
                  115,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "userMargin"
              }
            ]
          }
        },
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "userMargin"
          ]
        }
      ],
      "args": [
        {
          "name": "expectedGeneration",
          "type": "u64"
        }
      ]
    },
    {
      "name": "settlePosition",
      "discriminator": [
        33,
        156,
        74,
        218,
        215,
        42,
        112,
        175
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "feed"
        },
        {
          "name": "userMargin",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "userMargin"
              },
              {
                "kind": "arg",
                "path": "nonce"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "marginVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  103,
                  105,
                  110,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "feeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  101,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "relations": [
            "userMargin"
          ]
        },
        {
          "name": "actor",
          "writable": true,
          "signer": true
        }
      ],
      "args": [
        {
          "name": "nonce",
          "type": "u64"
        }
      ]
    },
    {
      "name": "updatePrice",
      "discriminator": [
        61,
        34,
        117,
        155,
        75,
        34,
        123,
        208
      ],
      "accounts": [
        {
          "name": "feed",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  105,
                  99,
                  101,
                  45,
                  102,
                  101,
                  101,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "source.market",
                "account": "sourceConfig"
              }
            ]
          }
        },
        {
          "name": "source",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  111,
                  117,
                  114,
                  99,
                  101,
                  45,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "source.market",
                "account": "sourceConfig"
              }
            ]
          }
        },
        {
          "name": "publisher",
          "signer": true,
          "relations": [
            "source"
          ]
        }
      ],
      "args": [
        {
          "name": "update",
          "type": {
            "defined": {
              "name": "priceUpdate"
            }
          }
        }
      ]
    },
    {
      "name": "withdrawLp",
      "discriminator": [
        225,
        221,
        45,
        211,
        49,
        60,
        51,
        163
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "lpPosition",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "lpVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  112,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "lpPosition"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minAssets",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdrawMargin",
      "discriminator": [
        124,
        222,
        8,
        141,
        181,
        108,
        15,
        176
      ],
      "accounts": [
        {
          "name": "book",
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
                  116,
                  45,
                  98,
                  111,
                  111,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "userMargin",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  45,
                  109,
                  97,
                  114,
                  103,
                  105,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "marginVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  103,
                  105,
                  110,
                  45,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "book.market",
                "account": "marketBook"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "userMargin"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "fixtureFeed",
      "discriminator": [
        25,
        49,
        46,
        39,
        184,
        68,
        175,
        170
      ]
    },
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
      "name": "lpPosition",
      "discriminator": [
        105,
        241,
        37,
        200,
        224,
        2,
        252,
        90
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
      "name": "marketBook",
      "discriminator": [
        233,
        234,
        178,
        35,
        52,
        91,
        54,
        29
      ]
    },
    {
      "name": "nativeVault",
      "discriminator": [
        231,
        152,
        115,
        157,
        25,
        85,
        252,
        69
      ]
    },
    {
      "name": "pilotBudget",
      "discriminator": [
        50,
        140,
        124,
        142,
        26,
        190,
        146,
        255
      ]
    },
    {
      "name": "pilotEnvelope",
      "discriminator": [
        219,
        231,
        178,
        135,
        209,
        147,
        82,
        229
      ]
    },
    {
      "name": "priceFeed",
      "discriminator": [
        189,
        103,
        252,
        23,
        152,
        35,
        243,
        156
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
    },
    {
      "name": "sessionGrant",
      "discriminator": [
        34,
        113,
        59,
        89,
        44,
        90,
        49,
        149
      ]
    },
    {
      "name": "sourceConfig",
      "discriminator": [
        117,
        187,
        163,
        170,
        177,
        60,
        248,
        102
      ]
    },
    {
      "name": "tradePosition",
      "discriminator": [
        37,
        143,
        119,
        76,
        200,
        164,
        122,
        202
      ]
    },
    {
      "name": "userMargin",
      "discriminator": [
        198,
        202,
        205,
        196,
        42,
        177,
        76,
        75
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
    },
    {
      "name": "priceObserved",
      "discriminator": [
        124,
        77,
        145,
        27,
        60,
        209,
        156,
        248
      ]
    },
    {
      "name": "sessionChanged",
      "discriminator": [
        185,
        82,
        255,
        175,
        167,
        232,
        171,
        235
      ]
    },
    {
      "name": "tradeOpened",
      "discriminator": [
        248,
        244,
        127,
        103,
        7,
        22,
        226,
        233
      ]
    },
    {
      "name": "tradeSettled",
      "discriminator": [
        22,
        119,
        166,
        225,
        175,
        53,
        93,
        216
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "wrongSource",
      "msg": "Observation does not match the registered price source"
    },
    {
      "code": 6001,
      "name": "invalidSequence",
      "msg": "Observation sequence or source slot did not advance"
    },
    {
      "code": 6002,
      "name": "invalidTimestamp",
      "msg": "Observation timestamp is outside the accepted range"
    },
    {
      "code": 6003,
      "name": "badObservation",
      "msg": "Observation price is outside V2 bounds"
    },
    {
      "code": 6004,
      "name": "warmup",
      "msg": "Oracle is warming up or recovering"
    },
    {
      "code": 6005,
      "name": "reduceOnly",
      "msg": "Oracle is reduce-only"
    },
    {
      "code": 6006,
      "name": "halted",
      "msg": "Oracle is halted"
    },
    {
      "code": 6007,
      "name": "invalidFeed",
      "msg": "Feed address or ownership does not match its market"
    },
    {
      "code": 6008,
      "name": "publisherConflict",
      "msg": "The registered price publisher cannot act on positions in this market"
    }
  ],
  "types": [
    {
      "name": "closeIntent",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "sequence",
            "type": "u64"
          },
          {
            "name": "expiresAtSlot",
            "type": "u64"
          },
          {
            "name": "minPayout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "closeReason",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "voluntary"
          },
          {
            "name": "knockout"
          },
          {
            "name": "cap"
          }
        ]
      }
    },
    {
      "name": "fixtureFeed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "mark",
            "type": "u128"
          },
          {
            "name": "sequence",
            "type": "u64"
          },
          {
            "name": "receivedAt",
            "type": "i64"
          }
        ]
      }
    },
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
      "name": "lpPosition",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "shares",
            "type": "u64"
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
      "name": "marketBook",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "config",
            "type": "pubkey"
          },
          {
            "name": "lpCapital",
            "type": "u64"
          },
          {
            "name": "reserved",
            "type": "u64"
          },
          {
            "name": "totalShares",
            "type": "u64"
          },
          {
            "name": "totalFree",
            "type": "u64"
          },
          {
            "name": "totalLocked",
            "type": "u64"
          },
          {
            "name": "longOi",
            "type": "u64"
          },
          {
            "name": "shortOi",
            "type": "u64"
          },
          {
            "name": "protocolFees",
            "type": "u64"
          },
          {
            "name": "active",
            "type": "bool"
          },
          {
            "name": "maxLeverage",
            "type": "u8"
          },
          {
            "name": "terms",
            "type": {
              "defined": {
                "name": "tradeTerms"
              }
            }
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
      "name": "nativeVault",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "observation",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "markLo",
            "type": "u64"
          },
          {
            "name": "markHi",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "sequence",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "openIntent",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "sequence",
            "type": "u64"
          },
          {
            "name": "expiresAtSlot",
            "type": "u64"
          },
          {
            "name": "limitPrice",
            "type": "u128"
          },
          {
            "name": "maxOpenFee",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "oracleStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "warmup"
          },
          {
            "name": "active"
          },
          {
            "name": "reduceOnly"
          },
          {
            "name": "halted"
          }
        ]
      }
    },
    {
      "name": "pilotBudget",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "cap",
            "type": "u64"
          },
          {
            "name": "spent",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "pilotEnvelope",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cap",
            "type": "u64"
          },
          {
            "name": "allocated",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceFeed",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "source",
            "type": "pubkey"
          },
          {
            "name": "publisher",
            "type": "pubkey"
          },
          {
            "name": "sourceCreatedAt",
            "type": "i64"
          },
          {
            "name": "latest",
            "type": {
              "defined": {
                "name": "observation"
              }
            }
          },
          {
            "name": "sourceSlot",
            "type": "u64"
          },
          {
            "name": "receivedAt",
            "type": "i64"
          },
          {
            "name": "depth",
            "type": "u64"
          },
          {
            "name": "lastGood",
            "type": {
              "defined": {
                "name": "observation"
              }
            }
          },
          {
            "name": "reportedVolatilityBps",
            "type": "u16"
          },
          {
            "name": "sourceValid",
            "type": "u8"
          },
          {
            "name": "status",
            "type": "u8"
          },
          {
            "name": "coherent",
            "type": "u8"
          },
          {
            "name": "head",
            "type": "u8"
          },
          {
            "name": "len",
            "type": "u8"
          },
          {
            "name": "padding",
            "type": "u8"
          },
          {
            "name": "history",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "observation"
                  }
                },
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "priceObserved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "sequence",
            "type": "u64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "oracleStatus"
              }
            }
          },
          {
            "name": "fast",
            "type": "u128"
          },
          {
            "name": "slow",
            "type": "u128"
          },
          {
            "name": "volatilityBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "priceUpdate",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "sourceProgram",
            "type": "pubkey"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "network",
            "type": {
              "defined": {
                "name": "sourceNetwork"
              }
            }
          },
          {
            "name": "sourceSlot",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "sequence",
            "type": "u64"
          },
          {
            "name": "mark",
            "type": "u128"
          },
          {
            "name": "depth",
            "type": "u64"
          },
          {
            "name": "volatilityBps",
            "type": "u16"
          },
          {
            "name": "sourceValid",
            "type": "bool"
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
    },
    {
      "name": "sessionChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "userMargin",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "delegate",
            "type": "pubkey"
          },
          {
            "name": "generation",
            "type": "u64"
          },
          {
            "name": "active",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "sessionGrant",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "userMargin",
            "type": "pubkey"
          },
          {
            "name": "delegate",
            "type": "pubkey"
          },
          {
            "name": "generation",
            "type": "u64"
          },
          {
            "name": "spent",
            "type": "u64"
          },
          {
            "name": "orders",
            "type": "u32"
          },
          {
            "name": "active",
            "type": "bool"
          },
          {
            "name": "limits",
            "type": {
              "defined": {
                "name": "sessionLimits"
              }
            }
          }
        ]
      }
    },
    {
      "name": "sessionLimits",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "expiresAtSlot",
            "type": "u64"
          },
          {
            "name": "maxMargin",
            "type": "u64"
          },
          {
            "name": "maxNotional",
            "type": "u64"
          },
          {
            "name": "maxLeverage",
            "type": "u8"
          },
          {
            "name": "budget",
            "type": "u64"
          },
          {
            "name": "maxOrders",
            "type": "u32"
          },
          {
            "name": "allowOpen",
            "type": "bool"
          },
          {
            "name": "allowClose",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "sourceConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "sourceProgram",
            "type": "pubkey"
          },
          {
            "name": "publisher",
            "type": "pubkey"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "version",
            "type": "u16"
          },
          {
            "name": "network",
            "type": {
              "defined": {
                "name": "sourceNetwork"
              }
            }
          }
        ]
      }
    },
    {
      "name": "sourceNetwork",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "mainnet"
          },
          {
            "name": "devnet"
          }
        ]
      }
    },
    {
      "name": "tradeOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "tradeSide"
              }
            }
          },
          {
            "name": "entry",
            "type": "u128"
          },
          {
            "name": "sequence",
            "type": "u64"
          },
          {
            "name": "margin",
            "type": "u64"
          },
          {
            "name": "notional",
            "type": "u64"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "fee",
            "type": "u64"
          },
          {
            "name": "feeVault",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "tradePosition",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "userMargin",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "tradeSide"
              }
            }
          },
          {
            "name": "margin",
            "type": "u64"
          },
          {
            "name": "leverage",
            "type": "u8"
          },
          {
            "name": "entry",
            "type": "u128"
          },
          {
            "name": "notional",
            "type": "u64"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "terms",
            "type": {
              "defined": {
                "name": "tradeTerms"
              }
            }
          }
        ]
      }
    },
    {
      "name": "tradeSettled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "actor",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "mark",
            "type": "u128"
          },
          {
            "name": "sequence",
            "type": "u64"
          },
          {
            "name": "pnl",
            "type": "i128"
          },
          {
            "name": "payout",
            "type": "u64"
          },
          {
            "name": "fee",
            "type": "u64"
          },
          {
            "name": "feeVault",
            "type": "pubkey"
          },
          {
            "name": "keeperReward",
            "type": "u64"
          },
          {
            "name": "reason",
            "type": {
              "defined": {
                "name": "closeReason"
              }
            }
          }
        ]
      }
    },
    {
      "name": "tradeSide",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "long"
          },
          {
            "name": "short"
          }
        ]
      }
    },
    {
      "name": "tradeTerms",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cap",
            "type": "u8"
          },
          {
            "name": "openBps",
            "type": "u16"
          },
          {
            "name": "closeBps",
            "type": "u16"
          },
          {
            "name": "koBps",
            "type": "u16"
          },
          {
            "name": "rewardCap",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "userMargin",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "free",
            "type": "u64"
          },
          {
            "name": "locked",
            "type": "u64"
          },
          {
            "name": "nextNonce",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
