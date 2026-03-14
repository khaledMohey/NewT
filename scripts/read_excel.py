# -*- coding: utf-8 -*-
import pandas as pd
import sys
path = r'c:\Users\khale\OneDrive\Desktop\أصحاب صيدليات مصر متصنفة (2).xlsx'
try:
    df = pd.read_excel(path)
    print('Columns:', list(df.columns))
    print('Rows:', len(df))
    print('--- Sample ---')
    print(df.head(5).to_string())
except Exception as e:
    print('Error:', e)
    sys.exit(1)
