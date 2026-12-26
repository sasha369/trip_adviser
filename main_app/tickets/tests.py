from datetime import timedelta

from accounts.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from trips.models import Trip

from .models import Ticket, TicketGroup


class TicketCreateApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="tester",
            email="tester@example.com",
            password="secret123",
        )
        today = timezone.localdate()
        self.trip = Trip.objects.create(
            user=self.user,
            title="Поездка",
            start_date=today,
            end_date=today + timedelta(days=5),
            origin="Москва",
            destination="Сочи",
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.url = f"/api/trips/{self.trip.id}/tickets/"
        self.departure = timezone.now().replace(microsecond=0)
        self.arrival = self.departure + timedelta(hours=2)

    def payload(self, **extra):
        data = {
            "transport_type": "train",
            "departure_at": self.departure.isoformat(),
            "arrival_at": self.arrival.isoformat(),
            "origin_point": "Москва",
            "destination_point": "Сочи",
            "route_number": "123А",
            "seat": "12",
        }
        data.update(extra)
        return data

    def test_create_with_direction_creates_new_chain(self):
        response = self.client.post(
            self.url, self.payload(direction="outbound"), format="json"
        )

        self.assertEqual(response.status_code, 201, response.data)
        ticket = Ticket.objects.get(id=response.data["id"])
        self.assertEqual(ticket.group.direction, "outbound")
        self.assertEqual(ticket.group.trip_id, self.trip.id)

    def test_create_with_group_uses_existing_chain(self):
        group = TicketGroup.objects.create(trip=self.trip, direction="return")

        response = self.client.post(
            self.url, self.payload(group=str(group.id)), format="json"
        )

        self.assertEqual(response.status_code, 201, response.data)
        ticket = Ticket.objects.get(id=response.data["id"])
        self.assertEqual(ticket.group_id, group.id)
        self.assertEqual(TicketGroup.objects.filter(trip=self.trip).count(), 1)

    def test_create_second_ticket_in_short_connection_returns_422(self):
        first = self.client.post(
            self.url, self.payload(direction="outbound"), format="json"
        )
        self.assertEqual(first.status_code, 201, first.data)

        second_departure = self.arrival + timedelta(minutes=10)
        response = self.client.post(
            self.url,
            self.payload(
                direction="outbound",
                departure_at=second_departure.isoformat(),
                arrival_at=(second_departure + timedelta(hours=1)).isoformat(),
            ),
            format="json",
        )

        self.assertEqual(response.status_code, 422, response.data)
        self.assertEqual(response.data["code"], "connection_gap")
