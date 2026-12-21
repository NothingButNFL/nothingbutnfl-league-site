// ============================================================================================================
// Base position overall formulas (depth chart): how a player rates at each position. EDIT THIS FILE to tune them.
//
// Fitted to EA's own overalls (Madden 27, Week 14 ratings: every player's attributes and his Madden overall) by
// tools/fit_position_formulas.py, so a player at his own position comes out within about half a point of Madden.
// Each position has archetypes; each archetype has attribute weights adding up to 1.0 and its own desired_low (L)
// and desired_high (H). A player's overall at a position = the BEST of its archetypes, each computed as
//   clamp(round((sum(attr * weight) - L) * (99 / (H - L))), 40, 99)
// (3-letter Madden codes; specialist-config.js › attributeCodes maps them to EA's attribute names.)
// Only archetypes EA's players actually fit are kept (e.g. no Receiving Back: no HB in the ratings is rated as one).
//
// On the depth chart these are used for players OUT of their own position: his league overall is moved by the
// difference between the formula at the new spot and the formula at his own position, so team upgrades still count.
// K and P have no formula here; they keep their league overall.
// ============================================================================================================
const positionFormulaConfig = {
  "meta": {
    "version": "2.0.0",
    "fitted": "Madden 27 Week 14 (EA ratings)",
    "formula": "clamp(round((sum(attr * weight) - desired_low) * (99 / (desired_high - desired_low))), 40, 99)",
    "base_position_rule": "Calculate OVR for each archetype under the target position and take Math.max(...archetype_ovrs)."
  },
  "positions": {
    "QB": {
      "archetypes": {
        "Strong Arm": {
          "desired_low": 46.16,
          "desired_high": 95.3,
          "weights": {
            "THP": 0.271,
            "MAC": 0.198,
            "AWR": 0.153,
            "SAC": 0.133,
            "DAC": 0.112,
            "TUP": 0.058,
            "TOR": 0.032,
            "PAC": 0.025,
            "STR": 0.01,
            "BSK": 0.008
          }
        },
        "Scrambler": {
          "desired_low": 46.63,
          "desired_high": 95.76,
          "weights": {
            "THP": 0.219,
            "SAC": 0.124,
            "MAC": 0.117,
            "TOR": 0.112,
            "BSK": 0.107,
            "SPD": 0.079,
            "TUP": 0.077,
            "AWR": 0.07,
            "ACC": 0.054,
            "DAC": 0.015,
            "CAR": 0.013,
            "AGI": 0.007,
            "COD": 0.006
          }
        }
      }
    },
    "HB": {
      "archetypes": {
        "Elusive Back": {
          "desired_low": 53.44,
          "desired_high": 93.76,
          "weights": {
            "SPD": 0.146,
            "ACC": 0.137,
            "AWR": 0.114,
            "AGI": 0.114,
            "BCV": 0.108,
            "CAR": 0.091,
            "JKM": 0.089,
            "SPM": 0.077,
            "COD": 0.067,
            "BTK": 0.046,
            "SRR": 0.006,
            "CTH": 0.005
          }
        },
        "Power Back": {
          "desired_low": 52.13,
          "desired_high": 93.89,
          "weights": {
            "CAR": 0.144,
            "TRK": 0.134,
            "AWR": 0.117,
            "BTK": 0.105,
            "SFA": 0.101,
            "ACC": 0.091,
            "STR": 0.091,
            "SPD": 0.084,
            "BCV": 0.084,
            "AGI": 0.049
          }
        }
      }
    },
    "FB": {
      "archetypes": {
        "Blocking": {
          "desired_low": 37.63,
          "desired_high": 90.35,
          "weights": {
            "LBK": 0.309,
            "STR": 0.211,
            "SRR": 0.151,
            "ACC": 0.138,
            "AWR": 0.093,
            "TRK": 0.076,
            "PBK": 0.022
          }
        },
        "Utility": {
          "desired_low": 38.67,
          "desired_high": 86.7,
          "weights": {
            "STR": 0.185,
            "ACC": 0.172,
            "CAR": 0.158,
            "CTH": 0.135,
            "SRR": 0.127,
            "AWR": 0.077,
            "IBL": 0.069,
            "TRK": 0.053,
            "LBK": 0.024
          }
        }
      }
    },
    "WR": {
      "archetypes": {
        "Deep Threat": {
          "desired_low": 43.42,
          "desired_high": 95.78,
          "weights": {
            "ACC": 0.152,
            "CIT": 0.125,
            "CTH": 0.119,
            "MRR": 0.093,
            "REL": 0.083,
            "AWR": 0.082,
            "SPC": 0.076,
            "SPD": 0.071,
            "AGI": 0.054,
            "SRR": 0.045,
            "JMP": 0.043,
            "BCV": 0.021,
            "DRR": 0.019,
            "JKM": 0.012,
            "COD": 0.005
          }
        },
        "Playmaker": {
          "desired_low": 39.51,
          "desired_high": 96.27,
          "weights": {
            "SPD": 0.123,
            "MRR": 0.118,
            "JKM": 0.115,
            "AGI": 0.112,
            "ACC": 0.088,
            "AWR": 0.076,
            "CTH": 0.076,
            "DRR": 0.067,
            "BCV": 0.058,
            "CIT": 0.05,
            "SRR": 0.041,
            "COD": 0.03,
            "SPC": 0.019,
            "REL": 0.014,
            "STR": 0.013
          }
        }
      }
    },
    "TE": {
      "archetypes": {
        "Vertical Threat": {
          "desired_low": 39.83,
          "desired_high": 87.56,
          "weights": {
            "CTH": 0.117,
            "SPD": 0.113,
            "CIT": 0.107,
            "MRR": 0.103,
            "AWR": 0.093,
            "ACC": 0.087,
            "AGI": 0.073,
            "SRR": 0.066,
            "REL": 0.051,
            "SPC": 0.043,
            "DRR": 0.036,
            "RBF": 0.035,
            "IBL": 0.03,
            "RBK": 0.022,
            "RBP": 0.012,
            "PBK": 0.012
          }
        },
        "Possession": {
          "desired_low": 37.09,
          "desired_high": 82.81,
          "weights": {
            "CIT": 0.145,
            "SRR": 0.113,
            "PBK": 0.103,
            "AWR": 0.103,
            "CTH": 0.091,
            "RBF": 0.069,
            "AGI": 0.055,
            "RBP": 0.052,
            "MRR": 0.05,
            "RBK": 0.049,
            "LBK": 0.045,
            "REL": 0.042,
            "ACC": 0.039,
            "STR": 0.033,
            "SPC": 0.011
          }
        }
      }
    },
    "OT": {
      "archetypes": {
        "Pass Protector": {
          "desired_low": 29.61,
          "desired_high": 96.45,
          "weights": {
            "PBF": 0.319,
            "PBP": 0.228,
            "PBK": 0.173,
            "AWR": 0.158,
            "IBL": 0.04,
            "LBK": 0.034,
            "STR": 0.019,
            "AGI": 0.018,
            "ACC": 0.011
          }
        },
        "Power": {
          "desired_low": 29.79,
          "desired_high": 95.23,
          "weights": {
            "RBK": 0.164,
            "STR": 0.147,
            "RBP": 0.13,
            "PBF": 0.101,
            "AWR": 0.096,
            "PBP": 0.081,
            "PBK": 0.071,
            "IBL": 0.055,
            "RBF": 0.046,
            "SPD": 0.037,
            "LBK": 0.031,
            "ACC": 0.031,
            "AGI": 0.01
          }
        }
      }
    },
    "OG": {
      "archetypes": {
        "Power": {
          "desired_low": 31.05,
          "desired_high": 93.93,
          "weights": {
            "PBP": 0.195,
            "STR": 0.138,
            "AWR": 0.11,
            "RBP": 0.104,
            "PBF": 0.101,
            "RBK": 0.1,
            "IBL": 0.074,
            "LBK": 0.071,
            "RBF": 0.04,
            "SPD": 0.035,
            "AGI": 0.02,
            "ACC": 0.012
          }
        }
      }
    },
    "C": {
      "archetypes": {
        "Pass Protector": {
          "desired_low": 31.67,
          "desired_high": 94.82,
          "weights": {
            "PBF": 0.285,
            "PBP": 0.193,
            "AWR": 0.163,
            "RBF": 0.15,
            "STR": 0.131,
            "AGI": 0.034,
            "SPD": 0.024,
            "IBL": 0.02
          }
        },
        "Power": {
          "desired_low": 32.72,
          "desired_high": 94.79,
          "weights": {
            "RBP": 0.179,
            "AWR": 0.166,
            "STR": 0.143,
            "RBK": 0.101,
            "PBP": 0.08,
            "LBK": 0.061,
            "PBF": 0.059,
            "IBL": 0.05,
            "RBF": 0.047,
            "PBK": 0.045,
            "ACC": 0.038,
            "SPD": 0.022,
            "AGI": 0.009
          }
        }
      }
    },
    "LE": {
      "archetypes": {
        "Speed Rusher": {
          "desired_low": 34.51,
          "desired_high": 94.25,
          "weights": {
            "FMV": 0.233,
            "ACC": 0.146,
            "TAK": 0.144,
            "AWR": 0.131,
            "SPD": 0.1,
            "AGI": 0.089,
            "PUR": 0.087,
            "STR": 0.044,
            "PRC": 0.016,
            "PMV": 0.01
          }
        },
        "Power Rusher": {
          "desired_low": 34.74,
          "desired_high": 94.13,
          "weights": {
            "PMV": 0.233,
            "STR": 0.155,
            "TAK": 0.151,
            "AWR": 0.136,
            "ACC": 0.096,
            "SPD": 0.084,
            "PUR": 0.078,
            "AGI": 0.054,
            "FMV": 0.007,
            "PRC": 0.006
          }
        },
        "Run Stopper": {
          "desired_low": 34.93,
          "desired_high": 94.31,
          "weights": {
            "TAK": 0.187,
            "BSH": 0.175,
            "PRC": 0.159,
            "PUR": 0.139,
            "STR": 0.121,
            "ACC": 0.079,
            "AGI": 0.043,
            "SPD": 0.038,
            "AWR": 0.025,
            "FMV": 0.018,
            "PMV": 0.016
          }
        }
      }
    },
    "RE": {
      "archetypes": {
        "Speed Rusher": {
          "desired_low": 34.24,
          "desired_high": 94.24,
          "weights": {
            "FMV": 0.24,
            "ACC": 0.157,
            "TAK": 0.149,
            "AWR": 0.12,
            "AGI": 0.096,
            "SPD": 0.084,
            "PUR": 0.07,
            "STR": 0.046,
            "PRC": 0.026,
            "PMV": 0.012
          }
        },
        "Power Rusher": {
          "desired_low": 33.95,
          "desired_high": 94.18,
          "weights": {
            "PMV": 0.214,
            "TAK": 0.154,
            "STR": 0.152,
            "AWR": 0.143,
            "PUR": 0.087,
            "ACC": 0.086,
            "SPD": 0.07,
            "AGI": 0.069,
            "BSH": 0.014,
            "FMV": 0.011
          }
        },
        "Run Stopper": {
          "desired_low": 33.65,
          "desired_high": 94.48,
          "weights": {
            "TAK": 0.189,
            "BSH": 0.179,
            "STR": 0.132,
            "PRC": 0.121,
            "PUR": 0.099,
            "ACC": 0.078,
            "AWR": 0.064,
            "AGI": 0.052,
            "SPD": 0.047,
            "FMV": 0.029,
            "PMV": 0.01
          }
        }
      }
    },
    "DT": {
      "archetypes": {
        "Run Stopper": {
          "desired_low": 35.06,
          "desired_high": 94.15,
          "weights": {
            "BSH": 0.233,
            "STR": 0.21,
            "TAK": 0.179,
            "PRC": 0.125,
            "PUR": 0.084,
            "ACC": 0.064,
            "AWR": 0.04,
            "AGI": 0.035,
            "SPD": 0.03
          }
        },
        "Power Rusher": {
          "desired_low": 33.59,
          "desired_high": 94.62,
          "weights": {
            "STR": 0.214,
            "PMV": 0.175,
            "AWR": 0.134,
            "TAK": 0.121,
            "ACC": 0.075,
            "PUR": 0.073,
            "SPD": 0.07,
            "PRC": 0.067,
            "FMV": 0.047,
            "BSH": 0.024
          }
        }
      }
    },
    "LOLB": {
      "archetypes": {
        "Speed Rusher": {
          "desired_low": 38.52,
          "desired_high": 91.96,
          "weights": {
            "TAK": 0.176,
            "BSH": 0.151,
            "PUR": 0.145,
            "SPD": 0.127,
            "PRC": 0.093,
            "STR": 0.071,
            "ACC": 0.054,
            "AWR": 0.04,
            "ZON": 0.038,
            "MAN": 0.035,
            "COD": 0.032,
            "POW": 0.027,
            "AGI": 0.011
          }
        },
        "Run Stopper": {
          "desired_low": 38.14,
          "desired_high": 92.23,
          "weights": {
            "BSH": 0.167,
            "TAK": 0.165,
            "PUR": 0.158,
            "ACC": 0.105,
            "STR": 0.101,
            "PRC": 0.064,
            "AWR": 0.063,
            "ZON": 0.045,
            "POW": 0.041,
            "SPD": 0.033,
            "COD": 0.028,
            "AGI": 0.016,
            "PMV": 0.014
          }
        },
        "Pass Coverage": {
          "desired_low": 37.76,
          "desired_high": 92.14,
          "weights": {
            "ZON": 0.192,
            "AWR": 0.173,
            "TAK": 0.137,
            "ACC": 0.127,
            "PUR": 0.101,
            "SPD": 0.08,
            "PRC": 0.05,
            "MAN": 0.049,
            "COD": 0.04,
            "AGI": 0.024,
            "STR": 0.021,
            "BSH": 0.006
          }
        }
      }
    },
    "ROLB": {
      "archetypes": {
        "Run Stopper": {
          "desired_low": 36.95,
          "desired_high": 91.6,
          "weights": {
            "TAK": 0.158,
            "BSH": 0.151,
            "PUR": 0.127,
            "SPD": 0.103,
            "STR": 0.085,
            "PRC": 0.085,
            "ACC": 0.074,
            "ZON": 0.066,
            "AWR": 0.058,
            "COD": 0.03,
            "POW": 0.019,
            "MAN": 0.016,
            "FMV": 0.015,
            "AGI": 0.013
          }
        }
      }
    },
    "MLB": {
      "archetypes": {
        "Field General": {
          "desired_low": 39.97,
          "desired_high": 90.75,
          "weights": {
            "PUR": 0.187,
            "ZON": 0.154,
            "TAK": 0.144,
            "ACC": 0.093,
            "PRC": 0.086,
            "AWR": 0.069,
            "STR": 0.063,
            "AGI": 0.058,
            "MAN": 0.054,
            "COD": 0.049,
            "BSH": 0.025,
            "SPD": 0.018
          }
        },
        "Run Stopper": {
          "desired_low": 39.14,
          "desired_high": 91.93,
          "weights": {
            "TAK": 0.209,
            "PUR": 0.141,
            "PRC": 0.113,
            "BSH": 0.111,
            "STR": 0.11,
            "ACC": 0.077,
            "AWR": 0.066,
            "SPD": 0.046,
            "ZON": 0.045,
            "AGI": 0.031,
            "MAN": 0.029,
            "COD": 0.011,
            "POW": 0.011
          }
        }
      }
    },
    "CB": {
      "archetypes": {
        "Man to Man": {
          "desired_low": 39.43,
          "desired_high": 95.28,
          "weights": {
            "MAN": 0.234,
            "SPD": 0.197,
            "ACC": 0.195,
            "AWR": 0.114,
            "PRS": 0.068,
            "COD": 0.053,
            "PRC": 0.052,
            "AGI": 0.033,
            "TAK": 0.032,
            "ZON": 0.022
          }
        },
        "Zone": {
          "desired_low": 39.79,
          "desired_high": 94.84,
          "weights": {
            "ACC": 0.2,
            "SPD": 0.181,
            "ZON": 0.173,
            "AWR": 0.115,
            "PRC": 0.067,
            "MAN": 0.066,
            "TAK": 0.057,
            "COD": 0.049,
            "AGI": 0.048,
            "PRS": 0.044
          }
        }
      }
    },
    "FS": {
      "archetypes": {
        "Zone": {
          "desired_low": 35.91,
          "desired_high": 91.64,
          "weights": {
            "AWR": 0.183,
            "SPD": 0.134,
            "TAK": 0.109,
            "ZON": 0.106,
            "ACC": 0.104,
            "MAN": 0.081,
            "PUR": 0.072,
            "AGI": 0.072,
            "PRC": 0.066,
            "COD": 0.04,
            "STR": 0.033
          }
        }
      }
    },
    "SS": {
      "archetypes": {
        "Zone": {
          "desired_low": 35.97,
          "desired_high": 91.57,
          "weights": {
            "AWR": 0.192,
            "SPD": 0.16,
            "ZON": 0.118,
            "MAN": 0.111,
            "ACC": 0.097,
            "AGI": 0.081,
            "TAK": 0.081,
            "PUR": 0.041,
            "PRC": 0.041,
            "STR": 0.03,
            "COD": 0.024,
            "BSH": 0.024
          }
        },
        "Run Support": {
          "desired_low": 37.78,
          "desired_high": 91.56,
          "weights": {
            "PRC": 0.157,
            "TAK": 0.154,
            "SPD": 0.139,
            "PUR": 0.107,
            "AWR": 0.084,
            "ACC": 0.07,
            "AGI": 0.065,
            "ZON": 0.065,
            "POW": 0.06,
            "MAN": 0.049,
            "COD": 0.02,
            "BSH": 0.02,
            "STR": 0.01
          }
        }
      }
    }
  }
};
