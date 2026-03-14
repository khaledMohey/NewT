from rest_framework import serializers
from .models import Customer, CustomerPayment, Establishment, EstablishmentType, PharmacyLicense, PharmacyLicenseType
from django.utils import timezone


class CustomerPaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerPayment
        fields = ['id', 'customer_id', 'amount', 'payment_date', 'details', 'created_at']
        read_only_fields = ['id', 'created_at']


class CustomerSerializer(serializers.ModelSerializer):
    payments = CustomerPaymentSerializer(many=True, read_only=True)

    class Meta:
        model = Customer
        fields = '__all__'
        read_only_fields = ['created_at', 'updated_at']


class CustomerWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        exclude = ['created_at', 'updated_at']


class EstablishmentTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = EstablishmentType
        fields = ['id', 'name', 'sort_order']


class EstablishmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Establishment
        fields = '__all__'
        read_only_fields = ['created_at', 'updated_at']


class PharmacyLicenseTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = PharmacyLicenseType
        fields = ['id', 'name', 'sort_order']


class PharmacyLicenseSerializer(serializers.ModelSerializer):
    class Meta:
        model = PharmacyLicense
        fields = '__all__'
        read_only_fields = ['created_at', 'updated_at']
